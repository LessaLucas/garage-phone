import { spawnSync } from "node:child_process";
import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter, once } from "node:events";
import { createServer } from "node:net";
import { createServer as criarHttp } from "node:http";
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync, renameSync } from "node:fs";
import path from "node:path";
import {
  ajustesIniciais,
  validarLocal,
  prepararPastas,
  reservarPainel,
  carregar,
  gravarJson,
  raiz,
} from "../src/configuracao.mjs";
import { diagnosticar } from "../src/diagnostico.mjs";
import { arquivoAcesso } from "../src/autenticacao.mjs";
import { Motor } from "../src/motor.mjs";
import { Garagem } from "../src/garagem.mjs";
import { Recusa, AJUSTES } from "../src/regras.mjs";
import { portaLivre } from "../src/portas.mjs";
import { localDeTeste } from "./simulador.mjs";

const pasta = () => {
  const tmp = localDeTeste().avds;
  return { sdk: path.join(tmp, "Android SDK"), diretorio: path.join(tmp, "Dados locais") };
};
test("a primeira instalação escolhe a memória conforme o host e mantém o limite solicitado", () => {
  const gb = 1024 ** 3;
  assert.deepEqual(ajustesIniciais(1, 16 * gb, 10 * gb), {
    maximoAbertos: 1,
    ramReservadaMb: 2048,
    ramPorAndroidMb: 4096,
    custoPorAndroidMb: 5632,
  });
  for (const [total, livre] of [
    [8, 8],
    [16, 6],
  ]) {
    assert.equal(ajustesIniciais(2, total * gb, livre * gb).ramPorAndroidMb, 2048);
    assert.equal(ajustesIniciais(2, total * gb, livre * gb).maximoAbertos, 2);
  }
});

test("pastas exclusivas, nomes de rede validados e trava de catálogo", () => {
  const c = pasta();
  for (const extra of [
    { sdk: "." },
    { sdk: raiz },
    { diretorio: c.sdk },
    { diretorio: raiz },
    { porta: 5037 },
    { porta: 5555 },
    { porta: 9560 },
    { fuso: "Nao/Existe" },
    { nucleos: 0 },
    { gpu: "outro" },
    { enderecos: ["*"] },
    { enderecos: ["http://example.org"] },
  ])
    assert.throws(() => validarLocal({ ...c, ...extra }), Recusa);
  const local = validarLocal(c);
  mkdirSync(c.diretorio);
  const estranho = path.join(c.diretorio, "outro.txt");
  writeFileSync(estranho, "preservado");
  assert.throws(() => prepararPastas(local, true), Recusa);
  assert.equal(readFileSync(estranho, "utf8"), "preservado");
  const outra = prepararPastas(validarLocal(pasta()), true),
    prefixo = outra.prefixo;
  assert.equal(prepararPastas(outra).prefixo, prefixo);
  const liberar = reservarPainel(outra);
  assert.throws(() => reservarPainel(outra), Recusa);
  liberar();
  reservarPainel(outra)();
});
test("configuração UTF-8 do PowerShell e diretório com espaços", () => {
  const cfg = pasta();
  const arquivo = path.join(path.dirname(cfg.sdk), "config.json");
  writeFileSync(arquivo, "\uFEFF" + JSON.stringify(cfg));
  assert.equal(carregar(arquivo).sdk, cfg.sdk);
  gravarJson(arquivo, { ...cfg, porta: 9000 });
  assert.equal(carregar(arquivo).porta, 9000);
});
test("diagnóstico confere componentes, espaço e aceleração sem executar ADB real", async () => {
  const local = prepararPastas(validarLocal(pasta()), true);
  mkdirSync(path.join(local.sdk, local.imagem), { recursive: true });
  writeFileSync(path.join(local.sdk, local.imagem, "system.img"), "");
  gravarJson(arquivoAcesso(local), { versao: 1, sal: "a".repeat(64), hash: "b".repeat(128) });
  const valores = {
    plataforma: "win32",
    arquitetura: "x64",
    livre: async () => true,
    disponiveis: async () => true,
    disco: async () => ({ bavail: 100, bsize: 1e9 }),
    executar: async (_, args) =>
      ({
        version: "Android Debug Bridge version 1.0.41",
        "-version": "Android emulator version 37.3.10.0",
        "-accel-check": "accel:\r\n0\r\nWHPX is installed and usable.",
      })[args[0]],
  };
  assert.equal((await diagnosticar(local, valores)).ok, true);
  for (const extra of [
    { plataforma: "darwin" },
    { arquitetura: "arm64" },
    { executar: async () => "" },
    { disco: async () => ({ bavail: 1, bsize: 1e9 }) },
  ])
    assert.equal((await diagnosticar(local, { ...valores, ...extra })).ok, false);
});
test("verificação de entrega exige painel real da mesma versão respondendo na porta local", async (t) => {
  const local = prepararPastas(validarLocal(pasta()), true);
  const resposta = { aplicacao: "GaragePhone", demonstracao: true, versao: local.versao };
  const srv = criarHttp((req, res) => {
    assert.equal(req.url, "/api/saude");
    assert.equal(req.headers["x-garage-phone"], "1");
    res.end(JSON.stringify(resposta));
  });
  srv.listen(0, "127.0.0.1");
  await once(srv, "listening");
  t.after(() => srv.close());
  local.porta = srv.address().port;
  const medir = async (liberada) =>
    diagnosticar(local, {
      executar: async () => "",
      exigirPainel: true,
      livre: async () => liberada,
      disponiveis: async () => true,
    });
  const parado = await medir(true);
  assert.equal(parado.itens.find((i) => i.nome.startsWith("Porta ")).estado, "erro");
  assert.equal((await medir(false)).painelAtivo, false);
  resposta.demonstracao = false;
  resposta.versao = "outra";
  assert.equal((await medir(false)).painelAtivo, false);
  resposta.versao = local.versao;
  const ativo = await medir(false);
  assert.equal(ativo.painelAtivo, true);
  assert.equal(ativo.porta, srv.address().port);
});

test("a verificação de portas não encerra o serviço que as ocupa", async (t) => {
  const s = createServer();
  s.listen(0, "127.0.0.1");
  await once(s, "listening");
  t.after(() => s.close());
  assert.equal(await portaLivre(s.address().port), false);
  assert.equal(s.listening, true);
});
test("motor real monta arquivos e argumentos, adota somente seu AVD e preserva dados ao restaurar", async () => {
  const local = prepararPastas(validarLocal(pasta()), true);
  const chamadas = [];
  let dono = "",
    inicio;
  const m = new Motor(local, {
    executar: (exe, args, opts, fim) => {
      assert.equal(exe, local.adb);
      assert.ok(!opts.shell);
      chamadas.push(args);
      if (args[0] === "devices")
        return fim(null, dono ? "List of devices attached\r\nemulator-5554\tdevice\r\n" : "");
      assert.deepEqual(args.slice(0, 2), ["-s", "emulator-5554"]);
      if (args[2] === "emu" && args[3] === "avd") return fim(null, dono + "\r\nOK\r\n");
      if (args[3] === "getprop") return fim(null, "1\r\n");
      return fim(null, "");
    },
    criarProcesso: (exe, args, opts) => {
      inicio = { exe, args, opts };
      dono = args[1];
      return Object.assign(new EventEmitter(), { unref() {} });
    },
  });
  m.maquina = async () => ({ ramLivreMb: 16384, discoLivreGb: 150 });
  m.portasLivres = async () => true;
  const g = new Garagem(local, m, { ritmo: 1 });
  const a = g.criar({ nome: "Luz", cor: "azul", perfil: "android", ramMb: 3584, nucleos: 3 });
  assert.equal((await g.ligar(a.id).fim).erro, null);
  const argumento = (op) => inicio.args[inicio.args.indexOf(op) + 1];
  assert.equal(inicio.exe, local.emulador);
  assert.equal(argumento("-avd"), a.id);
  assert.equal(argumento("-memory"), "3584");
  assert.equal(argumento("-cores"), "3");
  assert.equal(argumento("-grpc"), "9554");
  assert.ok(inicio.args.includes("-grpc-use-token") && inicio.args.includes("-no-window"));
  assert.equal(inicio.opts.env.ANDROID_AVD_HOME, local.avds);
  const avd = path.join(local.avds, a.id + ".avd"),
    f = path.join(avd, "config.ini");
  const config = readFileSync(f, "utf8");
  assert.match(config, /hw.ramSize=3584/);
  assert.match(config, /hw.cpu.ncore=3/);
  assert.ok(config.includes(local.imagem));
  const gravado = path.join(avd, "arquivo-simulado");
  writeFileSync(gravado, "preservado");
  await m.entrada(a, ["shell", "input", "keyevent", "4"]);
  const n = chamadas.length;
  dono = "outro";
  await assert.rejects(m.entrada(a, ["shell", "input", "keyevent", "4"]), Recusa);
  assert.equal(chamadas.length, n + 1);
  assert.equal(chamadas.at(-1).at(-1), "name");
  dono = "";
  await g.observar();
  await g.aposentar(a.id, a.nome);
  assert.ok(!existsSync(avd));
  assert.ok(!existsSync(path.join(local.avds, a.id + ".ini")));
  const guardada = g.lixeira()[0].pasta;
  await g.restaurar(guardada);
  assert.equal(readFileSync(gravado, "utf8"), "preservado");
  assert.equal(readFileSync(f, "utf8"), config);
  assert.ok(readFileSync(path.join(local.avds, a.id + ".ini"), "utf8").includes(avd));
  renameSync(avd, avd + ".separado");
  await assert.rejects(m.prepararAvd(g.achar(a.id), AJUSTES), /restaure/);
});
test("instalador dividido do Business preserva a versão anterior se uma cópia falhar", async () => {
  const local = prepararPastas(validarLocal(pasta()), true);
  const m = new Motor(local);
  const pacote = "com.whatsapp.w4b";
  let falhar = false,
    comando;
  m.adb = async (_, args) => {
    if (args[1] === "pm") return "package:/data/app/base.apk\r\npackage:/data/app/split_x86.apk\r\n";
    if (args[0] === "pull") {
      if (falhar && args[1].endsWith("split_x86.apk")) throw new Recusa("interrompido");
      writeFileSync(args[2], falhar ? "parcial" : "inteiro");
    }
    if (args[0] === "install-multiple") comando = args;
    return "Success";
  };
  await m.guardarInstalador({}, pacote);
  falhar = true;
  await assert.rejects(m.guardarInstalador({}, pacote), Recusa);
  const arquivos = await m.instaladores(pacote);
  assert.equal(arquivos.length, 2);
  for (const arquivo of arquivos) assert.equal(readFileSync(arquivo, "utf8"), "inteiro");
  await m.instalar({}, pacote);
  assert.deepEqual(comando, ["install-multiple", "-r", ...arquivos]);
});

test("dois Androids compartilham APK até o fim das leituras e só depois aceitam outra versão", async () => {
  const local = prepararPastas(validarLocal(pasta()), true),
    m = new Motor(local);
  const pacote = "com.whatsapp";
  const pastaApk = path.join(local.instaladores, pacote);
  mkdirSync(pastaApk);
  const arquivo = path.join(pastaApk, "base.apk");
  writeFileSync(arquivo, "primeira");
  const um = Promise.withResolvers(),
    dois = Promise.withResolvers();
  m.adb = async (a, args) => {
    if (args[0] === "install") return a.promise;
    if (args[1] === "pm") return "package:/data/app/base.apk\n";
    if (args[0] === "pull") writeFileSync(args[2], "segunda");
    return "";
  };
  const primeira = m.instalar(um, pacote),
    segunda = m.instalar(dois, pacote);
  await assert.rejects(m.guardarInstalador({}, pacote), /em uso/);
  um.resolve("Success");
  assert.equal(await primeira, true);
  await assert.rejects(m.guardarInstalador({}, pacote), /em uso/);
  assert.equal(readFileSync(arquivo, "utf8"), "primeira");
  dois.resolve("sem resposta");
  await assert.rejects(segunda, /não confirmou/);
  await m.guardarInstalador({}, pacote);
  assert.equal(readFileSync(arquivo, "utf8"), "segunda");
});

test("CLI de instalação preserva SDK externo, dados e ajustes na repetição", () => {
  const tmp = localDeTeste().avds;
  const codigo = path.join(tmp, "GaragePhone local");
  const dados = path.join(tmp, "Dados locais");
  const emulador = path.join(tmp, "Outra pasta", "emulator.exe");
  const sdk = path.join(tmp, "Android SDK");
  for (const item of ["package.json", "src", "local.exemplo.json", "ferramentas/configurar.mjs"]) {
    cpSync(path.join(raiz, item), path.join(codigo, item), { recursive: true });
  }
  const executar = (...args) =>
    spawnSync(
      process.execPath,
      ["ferramentas/configurar.mjs", "--sdk", sdk, "--diretorio", dados, "--emulador", emulador, ...args],
      { cwd: codigo, encoding: "utf8" },
    );
  const primeiro = executar();
  assert.equal(primeiro.status, 0, primeiro.stderr);
  const configuracao = path.join(codigo, "local.json");
  const local = carregar(configuracao);
  assert.equal(local.emulador, emulador);
  const cadastro = path.join(local.dados, "garage-phone.json");
  const original = readFileSync(cadastro, "utf8");
  const conteudo = JSON.parse(original);
  assert.equal(conteudo.ajustes.maximoAbertos, 1);
  assert.equal(conteudo.ajustes.ligarComWindows, false);
  assert.equal(conteudo.ajustes.rodizio.ativo, false);
  assert.deepEqual(conteudo.androids, []);
  assert.equal(executar("--maximo", "3").status, 0);
  assert.equal(executar("--porta", "8800").status, 1);
  assert.equal(readFileSync(cadastro, "utf8"), original);
  renameSync(dados, dados + ".separado");
  assert.equal(executar().status, 1);
  assert.ok(!existsSync(dados));
});
