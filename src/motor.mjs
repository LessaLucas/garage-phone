// Conversa com o emulador e o adb. É a única parte que depende do Windows.
import { execFile, spawn } from "node:child_process";
import { existsSync, mkdirSync, openSync, closeSync } from "node:fs";
import { mkdir, readdir, rename, rm, stat, statfs, writeFile } from "node:fs/promises";
import { cpus, freemem, totalmem } from "node:os";
import path from "node:path";
import { portasLivres } from "./portas.mjs";
import { linkOficial, salvarApk } from "./apk.mjs";
import { Controle, descobrir, portaControle } from "./emulador.mjs";
import { Recusa, situacaoDoApp, recursos, APPS } from "./regras.mjs";

export const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

export class Motor {
  #controles = new Map();
  #atualizando = new Set();
  #instalacoes = new Map();
  constructor(local, { executar = execFile, criarProcesso = spawn } = {}) {
    this.local = local;
    this.adbExe =
      local.adb ?? path.join(local.sdk, "platform-tools", process.platform === "win32" ? "adb.exe" : "adb");
    this.executar = executar;
    this.criarProcesso = criarProcesso;
  }
  #ambiente() {
    const env = {
      ...process.env,
      ANDROID_SDK_ROOT: this.local.sdk,
      ANDROID_HOME: this.local.sdk,
      ANDROID_AVD_HOME: this.local.avds,
      ADB_LOCAL_TRANSPORT_MAX_PORT: "5683",
    };
    // O painel só gerencia o ADB deste servidor.
    for (const k of [
      "ANDROID_SERIAL",
      "ADB_SERVER_SOCKET",
      "ANDROID_ADB_SERVER_ADDRESS",
      "ANDROID_ADB_SERVER_PORT",
    ])
      delete env[k];
    return env;
  }
  portasLivres(a) {
    return portasLivres(a);
  }

  async controle(a) {
    if (this.local.controleNativo === false) return null;
    const anterior = this.#controles.get(a.id);
    if (anterior && !anterior.fechado) return anterior;
    const cfg = await descobrir(a);
    if (!cfg) return null;
    const existente = this.#controles.get(a.id);
    if (existente && !existente.fechado) return existente;
    const controle = new Controle(cfg);
    this.#controles.set(a.id, controle);
    return controle;
  }
  desconectar(a) {
    this.#controles.get(a.id)?.fechar();
    this.#controles.delete(a.id);
  }
  #rodar(args, { timeout = 15_000, binario = false } = {}) {
    return new Promise((ok, erro) =>
      this.executar(
        this.adbExe,
        args,
        {
          timeout,
          env: this.#ambiente(),
          encoding: binario ? "buffer" : "utf8",
          maxBuffer: 64 * 1024 * 1024,
          windowsHide: true,
        },
        (e, saida, falha) => {
          if (!e && (binario || !/^Failure\s*\[/m.test(saida))) return ok(saida);
          if (e?.code === "ENOENT")
            return erro(new Recusa("ADB não encontrado. Execute o diagnóstico no servidor."));
          const motivo = /INSTALL_[A-Z_]+/.exec(String(falha) + String(saida))?.[0];
          erro(new Recusa(motivo ? `O Android recusou a instalação (${motivo}).` : "O Android não respondeu."));
        },
      ),
    );
  }
  async corresponde(a) {
    const nome = await this.#rodar(["-s", "emulator-" + a.porta, "emu", "avd", "name"], { timeout: 5000 }).catch(
      () => "",
    );
    return nome.trim().split(/\r?\n/)[0] === a.id;
  }

  async adb(a, args, opcoes) {
    if (!(await this.corresponde(a)))
      throw new Recusa("Não foi possível confirmar a identidade do Android. Confira a porta e o ADB.");
    return this.#rodar(["-s", "emulator-" + a.porta, ...args], opcoes);
  }

  async conectados() {
    const saida = await this.#rodar(["devices"], { timeout: 8000 });
    return new Map([...saida.matchAll(/^emulator-(\d+)\s+(\S+)/gm)].map((m) => [Number(m[1]), m[2]]));
  }
  async pronto(a) {
    return (
      (await this.adb(a, ["shell", "getprop", "sys.boot_completed"], { timeout: 5000 }).catch(() => "")).trim() ===
      "1"
    );
  }

  async prepararAvd(a, ajustes) {
    const pasta = path.join(this.local.avds, a.id + ".avd");
    if (existsSync(path.join(pasta, "config.ini"))) {
      if (!existsSync(path.join(this.local.avds, a.id + ".ini"))) await this.#escreverIni(a.id);
      return;
    }
    if (a.preparado)
      throw new Recusa(
        "O Android já existia e os dados não foram encontrados. Confira o disco ou restaure o backup.",
      );
    const { ramMb, nucleos } = recursos(a, ajustes, this.local);
    if (existsSync(pasta) && (await readdir(pasta)).length)
      throw new Recusa("A pasta do Android contém dados, mas não tem config.ini. Verifique o backup.");
    await mkdir(pasta, { recursive: true });
    const ini = {
      AvdId: a.id,
      "avd.ini.displayname": a.id,
      "PlayStore.enabled": "true",
      "abi.type": "x86_64",
      "hw.cpu.arch": "x86_64",
      "hw.cpu.ncore": nucleos,
      "hw.ramSize": ramMb,
      "vm.heapSize": 256,
      "disk.dataPartition.size": "16G",
      "hw.lcd.width": 720,
      "hw.lcd.height": 1280,
      "hw.lcd.density": 320,
      "hw.keyboard": "yes",
      "hw.gpu.enabled": "yes",
      "hw.gpu.mode": "auto",
      "hw.audioInput": "no",
      "hw.sdCard": "no",
      "hw.camera.back": "none",
      "hw.camera.front": "none",
      "fastboot.forceColdBoot": "yes",
      "image.sysdir.1": this.local.imagem,
      "tag.id": "google_apis_playstore",
      "tag.display": "Google Play",
    };
    await writeFile(
      path.join(pasta, "config.ini"),
      Object.entries(ini)
        .map(([k, v]) => `${k}=${v}\n`)
        .join(""),
    );
    await this.#escreverIni(a.id);
  }
  #escreverIni(id) {
    return writeFile(
      path.join(this.local.avds, id + ".ini"),
      `avd.ini.encoding=UTF-8\npath=${path.join(this.local.avds, id + ".avd")}\ntarget=android-35\n`,
    );
  }

  // Devolve uma função que informa se o processo já encerrou.
  iniciar(a, ajustes) {
    const { ramMb, nucleos } = recursos(a, ajustes, this.local);
    const logs = path.join(this.local.dados, "logs");
    mkdirSync(logs, { recursive: true });
    const log = openSync(path.join(logs, a.id + ".log"), "w");
    let proc;
    try {
      proc = this.criarProcesso(
        this.local.emulador,
        [
          "-avd",
          a.id,
          "-port",
          String(a.porta),
          ...(this.local.controleNativo === false ? [] : ["-grpc", String(portaControle(a)), "-grpc-use-token"]),
          "-gpu",
          this.local.gpu,
          "-cores",
          String(nucleos),
          "-memory",
          String(ramMb),
          "-timezone",
          this.local.fuso ?? "America/Sao_Paulo",
          "-no-window",
          "-no-audio",
          "-no-boot-anim",
          "-no-snapshot",
          "-no-metrics",
        ],
        {
          stdio: ["ignore", log, log],
          windowsHide: true,
          detached: true,
          cwd: this.local.avds,
          env: this.#ambiente(),
        },
      );
    } finally {
      closeSync(log);
    }
    let fim = null;
    proc.on("error", () => {
      fim = "não iniciou";
    });
    proc.on("exit", (c) => {
      fim = "encerrou com código " + c;
    });
    proc.unref();
    return () => fim;
  }

  // Desligamento normal, para o WhatsApp gravar os dados antes de sair.
  async desligar(a) {
    await this.adb(a, ["shell", "reboot", "-p"], { timeout: 20_000 }).catch(() => {});
    for (let i = 0; i < 25; i++) {
      await esperar(2000);
      if (!(await this.conectados()).has(a.porta)) return;
    }
    await this.adb(a, ["emu", "kill"]);
    for (let i = 0; i < 10; i++) {
      await esperar(1000);
      if (!(await this.conectados()).has(a.porta)) return;
    }
    throw new Recusa("O Android ainda não confirmou o desligamento.");
  }

  async versao(a, pacote) {
    return (
      /versionName=(\S+)/.exec(
        await this.adb(a, ["shell", "dumpsys package " + pacote + " | grep -m1 versionName"]).catch(() => ""),
      )?.[1] ?? null
    );
  }
  async instaladores(pacote) {
    const pasta = path.join(this.local.instaladores, pacote);
    return (await readdir(pasta).catch(() => []))
      .filter((f) => f.endsWith(".apk"))
      .map((f) => path.join(pasta, f));
  }
  async instalarAvulso(a, arquivo) {
    const saida = await this.adb(a, ["install", "-r", arquivo], { timeout: 300_000 });
    if (!/\bSuccess\b/.test(saida)) throw new Recusa("O Android não confirmou a instalação.");
  }
  async instalar(a, pacote) {
    // Vários Androids podem ler os APKs ao mesmo tempo. Só a substituição é exclusiva.
    if (this.#atualizando.has(pacote)) throw new Recusa("Instalador em atualização. Aguarde.");
    this.#instalacoes.set(pacote, (this.#instalacoes.get(pacote) ?? 0) + 1);
    try {
      const arquivos = await this.instaladores(pacote);
      if (!arquivos.length) return false;
      const saida = await this.adb(a, [arquivos.length > 1 ? "install-multiple" : "install", "-r", ...arquivos], {
        timeout: 300_000,
      });
      if (!/\bSuccess\b/.test(saida)) throw new Recusa("O Android não confirmou a instalação.");
      await this.adb(a, ["shell", "cmd", "locale", "set-app-locales", pacote, "--locales", "pt-BR"]).catch(
        () => {},
      );
      return true;
    } finally {
      const ativas = this.#instalacoes.get(pacote) - 1;
      if (ativas) this.#instalacoes.set(pacote, ativas);
      else this.#instalacoes.delete(pacote);
    }
  }

  async #atualizarCache(pacote, montar) {
    if (this.#atualizando.has(pacote) || this.#instalacoes.has(pacote))
      throw new Recusa("O instalador já está em uso.");
    this.#atualizando.add(pacote);
    const pasta = path.join(this.local.instaladores, pacote),
      nova = pasta + ".novo",
      anterior = pasta + ".anterior";
    try {
      if (!existsSync(pasta) && existsSync(anterior)) await rename(anterior, pasta);
      await rm(nova, { recursive: true, force: true });
      await mkdir(nova, { recursive: true });
      await montar(nova);
      await rm(anterior, { recursive: true, force: true });
      if (existsSync(pasta)) await rename(pasta, anterior);
      try {
        await rename(nova, pasta);
      } catch (e) {
        if (existsSync(anterior)) await rename(anterior, pasta);
        throw e;
      }
      await rm(anterior, { recursive: true, force: true });
    } finally {
      try {
        await rm(nova, { recursive: true, force: true });
      } finally {
        this.#atualizando.delete(pacote);
      }
    }
  }

  // Copia o app já instalado neste Android, para os próximos dispensarem a Play Store.
  async guardarInstalador(a, pacote) {
    const partes = [...(await this.adb(a, ["shell", "pm", "path", pacote])).matchAll(/^package:(\S+\.apk)/gm)].map(
      (m) => m[1],
    );
    if (!partes.length) throw new Recusa("O app não está instalado neste Android.");
    await this.#atualizarCache(pacote, async (nova) => {
      for (const origem of partes) {
        if (!origem.startsWith("/") || !/^[-a-zA-Z0-9._]+\.apk$/.test(path.posix.basename(origem)))
          throw new Recusa("Caminho de APK inválido.");
        await this.adb(a, ["pull", origem, path.join(nova, path.posix.basename(origem))], { timeout: 180_000 });
      }
    });
  }
  async baixarWhatsapp() {
    const pagina = await fetch("https://www.whatsapp.com/android", {
      headers: { "user-agent": "Mozilla/5.0" },
      signal: AbortSignal.timeout(25_000),
      redirect: "error",
    });
    if (!pagina.ok) throw new Recusa("Site indisponível. Instale pela Play Store.");
    const url = linkOficial(await pagina.text());
    await this.#atualizarCache(APPS.whatsapp.pacote, async (nova) => {
      const r = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(300_000) });
      if (!r.ok || !r.body || !r.url.startsWith("https://"))
        throw new Recusa("Download indisponível. Use a Play Store.");
      const tamanho = await salvarApk(r.body, path.join(nova, "base.apk"));
      if (tamanho < 20_000_000) throw new Recusa("Arquivo incompleto. Use a Play Store.");
    });
  }
  abrirLoja(a) {
    return this.adb(a, [
      "shell",
      "monkey",
      "-p",
      "com.android.vending",
      "-c",
      "android.intent.category.LAUNCHER",
      "1",
    ]);
  }
  abrirPlay(a, pacote) {
    return this.adb(a, [
      "shell",
      "am",
      "start",
      "-a",
      "android.intent.action.VIEW",
      "-d",
      "market://details?id=" + pacote,
    ]);
  }

  // Um Android recém-ligado atualiza apps e fica lento. Espera a carga cair, por até 4 minutos.
  async assentar(a) {
    for (let i = 0; i < 48; i++) {
      const carga = parseFloat(await this.adb(a, ["shell", "cat", "/proc/loadavg"]).catch(() => "99"));
      if (carga < 6) return;
      await esperar(5000);
    }
  }
  async abrir(a, pacote) {
    const ler = async () =>
      situacaoDoApp(await this.adb(a, ["shell", "dumpsys", "activity", "activities"]).catch(() => ""), pacote);
    let situacao = "não confirmou";
    // Se o app travar ao abrir, tenta de novo.
    for (let i = 0; i < 24 && situacao === "não confirmou"; i++) {
      if (i % 8 === 0)
        await this.adb(a, ["shell", "monkey", "-p", pacote, "-c", "android.intent.category.LAUNCHER", "1"], {
          timeout: 45_000,
        }).catch(() => {});
      await esperar(4000);
      situacao = await ler();
    }
    // A tela inicial aparece antes da de cadastro. Confere de novo antes de contar como aberto.
    if (situacao === "aberto") {
      await esperar(6000);
      situacao = await ler();
    }
    return situacao;
  }

  async tela(a) {
    return { tipo: "image/png", dados: await this.adb(a, ["exec-out", "screencap", "-p"], { binario: true }) };
  }
  // Repouso não altera o bloqueio configurado pelo usuário.
  dormir(a) {
    return this.adb(a, ["shell", "input keyevent 223"]);
  }
  acordar(a) {
    return this.adb(a, ["shell", "input keyevent 224; wm dismiss-keyguard"]);
  }
  entrada(a, comando) {
    return this.adb(a, comando);
  }

  async maquina() {
    const antes = cpus();
    await esperar(400);
    const uso = cpus().map((c, i) => {
      const d = (k) => c.times[k] - antes[i].times[k],
        t = ["user", "nice", "sys", "idle", "irq"].reduce((s, k) => s + d(k), 0);
      return t ? 1 - d("idle") / t : 0;
    });
    const disco = await statfs(this.local.avds).catch(() => null);
    return {
      ramLivreMb: Math.round(freemem() / 1048576),
      ramTotalMb: Math.round(totalmem() / 1048576),
      cpu: uso.reduce((s, v) => s + v, 0) / uso.length,
      discoLivreGb: disco ? (disco.bavail * disco.bsize) / 1e9 : null,
    };
  }
  async tamanhoGb(id) {
    const pasta = path.join(this.local.avds, id + ".avd");
    const soma = async (p) =>
      (
        await Promise.all(
          (await readdir(p, { withFileTypes: true }).catch(() => [])).map((f) =>
            f.isDirectory()
              ? soma(path.join(p, f.name))
              : stat(path.join(p, f.name)).then(
                  (s) => s.size,
                  () => 0,
                ),
          ),
        )
      ).reduce((s, v) => s + v, 0);
    return (await soma(pasta)) / 1e9;
  }

  // Só disponibiliza a ficha na lixeira depois que o AVD foi movido por inteiro.
  async guardar(id, ficha) {
    const pasta = id + "_" + Date.now();
    const destino = path.join(this.local.lixeira, pasta);
    const avd = path.join(this.local.avds, id + ".avd");
    const ini = path.join(this.local.avds, id + ".ini");
    const reservado = path.join(destino, id + ".avd");
    const temAvd = existsSync(avd);
    if (ficha.preparado && !temAvd) throw new Recusa("AVD ausente. Confira o disco antes de aposentar.");
    await mkdir(destino);
    const temporario = path.join(destino, "ficha.novo");
    await writeFile(temporario, JSON.stringify({ ...ficha, preparado: temAvd }, null, 2), {
      flag: "wx",
      flush: true,
    });
    let moveu = false;
    try {
      if (temAvd) {
        await rename(avd, reservado);
        moveu = true;
      }
      if (existsSync(ini)) await rename(ini, path.join(destino, id + ".ini"));
      await rename(temporario, path.join(destino, "ficha.json"));
      return pasta;
    } catch (e) {
      if (moveu) await rename(reservado, avd);
      if (existsSync(path.join(destino, id + ".ini"))) await rename(path.join(destino, id + ".ini"), ini);
      throw e;
    }
  }
  async restaurar(pasta, id, preparado = false) {
    const origem = path.join(this.local.lixeira, pasta);
    const guardado = path.join(origem, id + ".avd"),
      volta = path.join(this.local.avds, id + ".avd");
    const ini = path.join(this.local.avds, id + ".ini");
    if (existsSync(volta) || existsSync(ini))
      throw new Recusa("Já há arquivos para este código. Confira os dados antes de restaurar.");
    const temAvd = existsSync(guardado);
    if (preparado && !temAvd) throw new Recusa("O AVD não está na lixeira. Confira o backup antes de restaurar.");
    if (temAvd) await rename(guardado, volta);
    try {
      if (temAvd) await this.#escreverIni(id);
      await rename(path.join(origem, "ficha.json"), path.join(origem, "restaurada.json"));
    } catch (e) {
      if (temAvd) {
        await rename(volta, guardado);
        await rm(ini, { force: true });
      }
      throw e;
    }
  }
}
