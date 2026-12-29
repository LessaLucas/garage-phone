import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { existsSync } from "node:fs";
import { access, statfs } from "node:fs/promises";
import { constants } from "node:fs";
import { cpus, totalmem } from "node:os";
import path from "node:path";
import { lerJson } from "./configuracao.mjs";
import { arquivoAcesso, credencialValida } from "./autenticacao.mjs";
import { portaLivre, portasLivres } from "./portas.mjs";

const chamar = promisify(execFile);
async function comando(exe, args) {
  const r = await chamar(exe, args, { windowsHide: true, timeout: 20000 });
  return r.stdout + "\n" + r.stderr;
}

export async function diagnosticar(
  local,
  {
    plataforma = process.platform,
    arquitetura = process.arch,
    executar = comando,
    exigirPainel = false,
    livre = portaLivre,
    disponiveis = portasLivres,
    disco = statfs,
  } = {},
) {
  const itens = [];
  let painelAtivo = false;
  function conferir(nome, ok, dica, opcional = false) {
    itens.push({ nome, estado: ok ? "ok" : opcional ? "aviso" : "erro", dica: ok ? "" : dica });
  }
  const [major, minor] = process.versions.node.split(".").map(Number);
  conferir(
    "Node.js " + process.versions.node,
    major > 22 || (major === 22 && minor >= 15),
    "Instale o Node.js 22.15 ou mais recente.",
  );
  conferir(
    "Windows x64",
    plataforma === "win32" && arquitetura === "x64",
    "Use Windows x64 no host real. O simulador roda com npm run demo.",
  );
  conferir("Configuração", !!local, "Execute ferramentas/instalar-windows.ps1.");
  if (local) {
    const rodar = async (exe, args) => {
      try {
        return await executar(exe, args);
      } catch {
        return "";
      }
    };
    const adb = await rodar(local.adb, ["version"]);
    conferir("ADB", /Android Debug Bridge version/i.test(adb), "Confira o SDK e instale platform-tools.");
    const emu = await rodar(local.emulador, ["-version"]);
    const versao = emu.match(/Android emulator version ([\d.]+)/i)?.[1] ?? "";
    conferir(("Android Emulator " + versao).trim(), !!versao, "Instale emulator ou ajuste o executável.");
    const aceleracao = versao && (await rodar(local.emulador, ["-accel-check"]));
    conferir(
      "Aceleração de hardware",
      !!aceleracao && /accel:\s*0\b/i.test(aceleracao),
      "Confira a virtualização no firmware e habilite Windows Hypervisor Platform. Reinicie o Windows.",
    );
    conferir(
      "Android 15 • Google Play x86_64",
      existsSync(path.join(local.sdk, local.imagem, "system.img")),
      "Instale a imagem API 35 com Google Play e arquitetura x86_64.",
    );
    conferir(
      "Pasta exclusiva",
      existsSync(path.join(local.diretorio, ".garage-phone")),
      "Prepare uma pasta vazia pelo instalador.",
    );
    for (const [nome, p] of Object.entries({
      dados: local.dados,
      avd: local.avds,
      instaladores: local.instaladores,
      lixeira: local.lixeira,
    })) {
      conferir(
        "Gravação em " + nome,
        await access(p, constants.W_OK).then(
          () => true,
          () => false,
        ),
        "Confira a pasta e as permissões do usuário.",
      );
    }
    const espaco = await disco(local.diretorio).catch(() => null);
    const gb = espaco ? (espaco.bavail * espaco.bsize) / 1e9 : null;
    conferir(
      "Disco livre" + (gb != null ? " (" + gb.toFixed(1) + " GB)" : ""),
      gb != null && gb >= local.reservaDiscoGb,
      "Deixe pelo menos " + local.reservaDiscoGb + " GB livres no volume de dados.",
    );
    conferir(
      "Memória e CPU",
      totalmem() >= 8 * 2 ** 30 && cpus().length >= local.nucleos,
      "Comece com um único aparelho e ajuste o uso de RAM e núcleos.",
      true,
    );
    let senha = false;
    try {
      senha = credencialValida(lerJson(arquivoAcesso(local)));
    } catch {
      /* Ausente ou ilegível. */
    }
    conferir("Senha do administrador", senha, "Use npm run senha no terminal.");
    const porta = await livre(local.porta);
    if (!porta)
      try {
        const r = await fetch("http://127.0.0.1:" + local.porta + "/api/saude", {
          headers: { "x-garage-phone": "1" },
          signal: AbortSignal.timeout(2000),
          redirect: "error",
        });
        const estado = await r.json();
        painelAtivo =
          r.ok &&
          estado.aplicacao === "GaragePhone" &&
          estado.demonstracao === false &&
          estado.versao === local.versao;
      } catch {
        /* Porta ocupada por outro serviço. */
      }
    conferir(
      "Porta " + local.porta + (painelAtivo ? " (painel ativo)" : ""),
      painelAtivo || (porta && !exigirPainel),
      porta
        ? "O painel está parado. Confira a tarefa GaragePhone e os logs locais."
        : "A porta não respondeu com a versão real esperada do painel. Confira o processo antes de prosseguir.",
    );
    let parLivre = false;
    for (let p = 5554; p <= 5680 && !parLivre; p += 2) parLivre = await disponiveis({ porta: p });
    conferir("Portas para novos aparelhos", parLivre, "Confira as portas de console, ADB e gRPC.", true);
  }
  return { ok: !itens.some((t) => t.estado === "erro"), painelAtivo, porta: local?.porta ?? null, itens };
}
