import assert from "node:assert/strict";
import test from "node:test";
import { createServer } from "node:http2";
import { once } from "node:events";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { inflateSync } from "node:zlib";
import { setTimeout as pausa } from "node:timers/promises";
import { Controle, codificar, descobrir, imagem, mensagens, portaControle } from "../src/emulador.mjs";
import { Garagem } from "../src/garagem.mjs";
import { criarServidor } from "../src/servidor.mjs";
import { Recusa } from "../src/regras.mjs";
import { localDeTeste, Simulador } from "./simulador.mjs";

function ambiente() {
  const local = localDeTeste(),
    motor = new Simulador(local),
    g = new Garagem(local, motor);
  const a = g.criar({ nome: "Teste", cor: "azul", whats: [{ app: "whatsapp" }] });
  g.situacoes.set(a.id, "ligado");
  return { g, motor, a, local };
}

test("descoberta exige processo, AVD e ambas as portas da ficha", async () => {
  const { a, local } = ambiente();
  const ini = join(local.avds, "pid_" + process.pid + ".ini");
  const gravar = (id, serial, porta) =>
    writeFileSync(
      ini,
      ["avd.id=" + id, "port.serial=" + serial, "grpc.port=" + porta, "grpc.token=simulado"].join("\r\n"),
    );
  for (const args of [
    ["outro", 5554, 9554],
    [a.id, 5556, 9554],
    [a.id, 5554, 9555],
  ]) {
    gravar(...args);
    assert.equal(await descobrir(a, local.avds), null);
  }
  gravar(a.id, a.porta, portaControle(a));
  assert.equal((await descobrir(a, local.avds)).porta, 9554);
});

test("respostas parciais e agrupadas, limites e PNG sem perda de cor", async () => {
  const dados = Buffer.from([0, 0, 0, 0, 4, 34, 2, 1, 2, 0, 0, 0, 0, 3, 34, 1, 3]);
  const lista = await Array.fromAsync(mensagens([dados.subarray(0, 1), dados.subarray(1, 7), dados.subarray(7)]));
  assert.deepEqual(
    lista.map((b) => [...imagem(b)]),
    [[1, 2], [3]],
  );
  await assert.rejects(Array.fromAsync(mensagens([dados.subarray(0, 8)])), Recusa);
  await assert.rejects(Array.fromAsync(mensagens([Buffer.from([0, 127, 0, 0, 0])])), Recusa);
  assert.throws(() => imagem(Buffer.from([34, 18, 9])), Recusa);
  await assert.rejects(codificar(Buffer.alloc(2), 1, 1), Recusa);
  const png = await codificar(Buffer.from([12, 23, 34, 255]), 1, 1);
  assert.deepEqual([...inflateSync(png.subarray(41, -16))], [0, 12, 23, 34, 255]);
});

test("canal HTTP/2 ordena o gesto, ignora outro dedo e digita uma vez", async () => {
  const s = createServer(),
    chamadas = [];
  s.on("stream", (fluxo, cab) => {
    const partes = [];
    fluxo.on("data", (parte) => partes.push(parte));
    fluxo.on("end", () => {
      chamadas.push([cab[":path"].split("/").pop(), Buffer.concat(partes).subarray(5)]);
      fluxo.respond({ "grpc-status": "0" });
      fluxo.end(Buffer.alloc(5));
    });
  });
  s.listen(0, "127.0.0.1");
  await once(s, "listening");
  const controle = new Controle({ porta: s.address().port, token: "simulado" });
  const dedo = (fase, id = "a") => controle.entrada({ tipo: "dedo", id, fase, x: 105, y: 230 });
  try {
    await dedo("inicio");
    await assert.rejects(dedo("inicio", "b"), Recusa);
    await dedo("fim", "b");
    await Promise.all([dedo("mover"), dedo("fim"), controle.entrada({ tipo: "texto", texto: "123" })]);
    assert.deepEqual(
      chamadas.map((c) => c[0]),
      ["sendTouch", "sendTouch", "sendTouch", "sendKey"],
    );
    assert.equal(chamadas[2][1].at(-1), 0);
    assert.equal(chamadas[3][1].subarray(-3).toString(), "123");
  } finally {
    controle.fechar();
    s.close();
  }
});

test("sem canal usa modo anterior, comando incerto não é duplicado e gesto inválido não passa", async () => {
  const { g, a, motor } = ambiente();
  const toque = { tipo: "toque", x: 10, y: 20 };
  await g.entrada(a.id, toque);
  await assert.rejects(g.entrada(a.id, { ...toque, tipo: "dedo", fase: "inicio", id: "a" }), Recusa);
  let tentativas = 0;
  motor.controle = async () => ({
    entrada() {
      tentativas++;
      throw Error("quebrou");
    },
  });
  await assert.rejects(g.entrada(a.id, toque), Recusa);
  for (const dados of [{ x: -1 }, { y: 8000 }, { fase: "outra" }, { id: "a/b" }]) {
    await assert.rejects(g.entrada(a.id, { ...toque, tipo: "dedo", fase: "inicio", id: "a", ...dados }), Recusa);
  }
  assert.equal(tentativas, 1);
  assert.equal(motor.enviados.length, 1);
});

test("dois navegadores compartilham uma transmissão, recebem mudanças e permitem repouso ao sair", async () => {
  const { g, a, motor } = ambiente();
  const s = criarServidor(g, { demonstracao: true });
  s.listen(0, "127.0.0.1");
  await once(s, "listening");
  const url = "http://127.0.0.1:" + s.address().port + "/api/androids/" + a.id + "/ao-vivo";
  const obter = () => fetch(url, { headers: { "x-garage-phone": "1" }, signal: AbortSignal.timeout(3000) });
  let abertas = 0,
    fechadas = 0;
  try {
    assert.equal((await fetch(url)).status, 403);
    assert.equal((await obter()).status, 204);
    motor.controle = async () => ({
      async *telas(signal) {
        abertas++;
        try {
          yield Buffer.alloc(120000, 1);
          await pausa(90);
          yield Buffer.alloc(120000, 2);
          if (!signal.aborted) await once(signal, "abort");
        } finally {
          fechadas++;
        }
      },
    });
    const [um, dois] = await Promise.all([obter(), obter()]);
    const ler = async (r) => {
      let buf = Buffer.alloc(0);
      const leitor = r.body.getReader();
      while (buf.length < 240008) {
        const { value, done } = await leitor.read();
        assert.equal(done, false);
        buf = Buffer.concat([buf, value]);
      }
      assert.equal(buf.readUInt32BE(0), 120000);
      assert.equal(buf[4], 1);
      assert.equal(buf[120008], 2);
      return leitor;
    };
    const [l1, l2] = await Promise.all([ler(um), ler(dois)]);
    await l1.cancel();
    await g.repousar(Date.now() + 60000);
    assert.equal(motor.apagados.size, 0);
    assert.equal(abertas, 1);
    assert.equal(fechadas, 0);
    await l2.cancel();
    for (let i = 0; i < 30 && !fechadas; i++) await pausa(10);
    assert.equal(fechadas, 1);
    await g.repousar(Date.now() + 60000);
    assert.ok(motor.apagados.has(a.id));
  } finally {
    s.closeAllConnections();
    s.close();
  }
});
