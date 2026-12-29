import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { setTimeout as esperar } from "node:timers/promises";
import { mkdirSync, readFileSync, readdirSync } from "node:fs";
import { Acesso, definirSenha, arquivoAcesso, origem } from "../src/autenticacao.mjs";
import { Garagem } from "../src/garagem.mjs";
import { Motor } from "../src/motor.mjs";
import { criarServidor } from "../src/servidor.mjs";
import { Recusa } from "../src/regras.mjs";
import { Simulador, localDeTeste } from "./simulador.mjs";
import { limiteApk, linkOficial } from "../src/apk.mjs";

const aleatoria = () => randomBytes(20).toString("hex");
async function ambiente(t) {
  const local = localDeTeste();
  const motor = new Simulador(local),
    g = new Garagem(local, motor, { ritmo: 1 });
  const a = g.criar({ nome: "Teste", perfil: "android", cor: "azul" });
  await g.ligar(a.id).fim;
  const senha = aleatoria();
  await definirSenha(local, senha);
  const acesso = new Acesso(local);
  const s = criarServidor(g, { acesso });
  s.listen(0, "127.0.0.1");
  await once(s, "listening");
  const base = "http://127.0.0.1:" + s.address().port;
  t.after(() => {
    acesso.fechar();
    s.closeAllConnections();
    s.close();
  });
  const chamar = (rota, { corpo, cookie, cab = {}, metodo } = {}) =>
    fetch(base + "/api/" + rota, {
      method: metodo ?? (corpo === undefined ? "GET" : "POST"),
      headers: { "x-garage-phone": "1", ...(cookie ? { cookie } : {}), ...cab },
      body: Buffer.isBuffer(corpo) ? corpo : JSON.stringify(corpo),
      signal: AbortSignal.timeout(5000),
    });
  const entrar = async () => {
    const r = await chamar("entrar", { corpo: { senha } });
    assert.equal(r.status, 200);
    const c = r.headers.get("set-cookie");
    assert.match(c, /HttpOnly; SameSite=Strict/);
    return c.split(";")[0];
  };
  return { local, g, motor, a, chamar, entrar, senha };
}

test("servidor real sem senha ou simulando demonstração recusa a inicialização", async () => {
  const local = localDeTeste();
  mkdirSync(local.dados);
  const g = new Garagem(local, new Motor({ ...local, sdk: local.avds }));
  assert.throws(() => criarServidor(g), Recusa);
  assert.throws(() => criarServidor(g, { demonstracao: true }), Recusa);
  assert.throws(() => new Acesso(local), Recusa);
  await assert.rejects(definirSenha(local, "curta"), Recusa);
});
test("login protege painel, vídeo, APK e comandos. Logout bloqueia reuso e encerra o fluxo", async (t) => {
  const { chamar, entrar, a, local, motor, senha } = await ambiente(t);
  assert.ok(!readFileSync(arquivoAcesso(local), "utf8").includes(senha));
  const prefixo = "androids/" + a.id + "/";
  for (const rota of ["painel", prefixo + "tela", prefixo + "ao-vivo"])
    assert.equal((await chamar(rota)).status, 401);
  for (const rota of ["androids", "desligar-todos", prefixo + "entrada", prefixo + "apk"])
    assert.equal((await chamar(rota, { corpo: {} })).status, 401);
  assert.equal(motor.ligados.size, 1);
  assert.equal((await chamar("entrar", { corpo: { senha }, cab: { origin: "https://example.org" } })).status, 403);
  assert.equal((await chamar("entrar", { corpo: { senha: aleatoria() } })).status, 401);
  const cookie = await entrar();
  const painel = await chamar("painel", { cookie });
  assert.equal(painel.status, 200);
  assert.equal(painel.headers.get("cache-control"), "no-store");
  assert.equal((await painel.json()).demonstracao, false);
  assert.equal((await chamar("painel", { cookie, cab: { "sec-fetch-site": "cross-site" } })).status, 403);
  assert.equal((await chamar("partida", { cookie, corpo: {} })).status, 404);
  let fim = false;
  motor.controle = async () => ({
    async *telas(signal) {
      yield Buffer.alloc(32, 1);
      if (!signal.aborted) await once(signal, "abort");
      fim = true;
    },
  });
  const resposta = await chamar(prefixo + "ao-vivo", { cookie });
  assert.equal(resposta.status, 200);
  const sair = await chamar("sair", { cookie, corpo: {} });
  assert.match(sair.headers.get("set-cookie"), /Max-Age=0/);
  await resposta.arrayBuffer();
  assert.ok(fim);
  assert.equal((await chamar("painel", { cookie })).status, 401);
});
test("links externos abrem somente a página inicial como documento no host correto", () => {
  const local = { porta: 8793, enderecos: [] };
  const headers = {
    host: "127.0.0.1:8793",
    "sec-fetch-site": "cross-site",
    "sec-fetch-mode": "navigate",
    "sec-fetch-dest": "document",
  };
  const req = { method: "GET", url: "/", headers };
  assert.ok(origem(req, local));
  assert.equal(origem({ ...req, url: "/api/painel" }, local), null);
  assert.equal(origem({ ...req, method: "POST" }, local), null);
  for (const campo of [
    { host: "outro.example.org" },
    { "sec-fetch-dest": "iframe" },
    { origin: "https://example.org" },
  ]) {
    assert.equal(origem({ ...req, headers: { ...headers, ...campo } }, local), null);
  }
});
test("somente hosts cadastrados via HTTPS recebem cookies remotos", () => {
  const local = { porta: 8793, enderecos: ["phone.example.org"] };
  const headers = { host: "phone.example.org", origin: "https://phone.example.org", "x-forwarded-proto": "https" };
  const proxy = { ...headers, host: "127.0.0.1:8793", "x-forwarded-host": headers.host };
  assert.equal(origem({ headers: proxy }, local).host, headers.host);
  assert.equal(origem({ headers: { ...proxy, "x-forwarded-host": "fora.example.org" } }, local), null);
  assert.match(origem({ headers }, local).cookie("x"), /^__Host-.*; Secure$/);
  assert.equal(origem({ headers: { ...headers, host: "outro.example.org" } }, local), null);
  assert.equal(origem({ headers: { ...headers, "x-forwarded-proto": "http" } }, local), null);
  assert.equal(origem({ headers: { ...headers, origin: "http://phone.example.org" } }, local), null);
});
test("sessões expiram, pertencem ao host e são revogadas ao trocar a senha", async (t) => {
  const local = localDeTeste(),
    senha = aleatoria();
  mkdirSync(local.dados);
  await definirSenha(local, senha);
  const acesso = new Acesso(local, { duracao: 100 });
  t.after(() => acesso.fechar());
  const { id } = await acesso.entrar(senha, "localhost");
  const signal = acesso.validar(id, "localhost");
  assert.ok(signal);
  assert.ok(!acesso.validar(id, "outro"));
  await esperar(150);
  assert.ok(signal.aborted);
  acesso.duracao = 30000;
  const segundo = await acesso.entrar(senha, "localhost"),
    anterior = acesso.validar(segundo.id, "localhost");
  await definirSenha(local, aleatoria());
  assert.ok(!acesso.validar(segundo.id, "localhost"));
  assert.ok(anterior.aborted);
});
test("limita tentativas de entrada e solicitações simultâneas", async (t) => {
  const { chamar, senha } = await ambiente(t);
  for (let i = 0; i < 5; i++) {
    const r = await chamar("entrar", { corpo: { senha: aleatoria() } });
    assert.equal(r.status, 401);
  }
  assert.equal((await chamar("entrar", { corpo: { senha } })).status, 429);
});
test("APK temporário fica no aparelho escolhido e é removido também após recusa", async (t) => {
  const { chamar, entrar, local, motor, a } = await ambiente(t);
  const cookie = await entrar();
  const instalar = (corpo, cab = { "content-type": "application/vnd.android.package-archive" }) =>
    chamar("androids/" + a.id + "/apk", { cookie, corpo, cab });
  const conteudo = Buffer.from([80, 75, 3, 4, 0, 0, 0]);
  let chamadas = 0;
  motor.instalarAvulso = async (destino, arquivo) => {
    assert.equal(destino.id, a.id);
    assert.deepEqual(readFileSync(arquivo), conteudo);
    chamadas++;
    if (chamadas === 2) throw new Recusa("Recusa de teste.");
  };
  assert.equal((await instalar(conteudo, {})).status, 413);
  assert.equal((await instalar(Buffer.alloc(8))).status, 409);
  assert.equal((await instalar(conteudo)).status, 200);
  assert.equal((await instalar(conteudo)).status, 409);
  assert.equal(chamadas, 2);
  assert.ok(!readdirSync(local.dados).some((f) => f.startsWith("apk-")));
  assert.equal(limiteApk, 320 * 1024 * 1024);
});
test("download só considera links HTTPS de domínios oficiais", () => {
  const exemplo = "https://www.whatsapp.com/android/teste.apk";
  assert.equal(linkOficial('<a href="' + exemplo + '">').href, exemplo);
  for (const texto of [
    "http://www.whatsapp.com/a.apk",
    "https://whatsapp.com.example.org/a.apk",
    "https://user@whatsapp.net/a.apk",
    "https://xwhatsapp.net/a.apk",
  ])
    assert.throws(() => linkOficial(texto), Recusa);
});
