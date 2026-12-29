import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { get } from "node:http";
import test from "node:test";
import { Garagem } from "../src/garagem.mjs";
import * as R from "../src/regras.mjs";
import { criarServidor } from "../src/servidor.mjs";
import { Simulador, localDeTeste } from "./simulador.mjs";

const zap = (app = "whatsapp", telefone = "") => ({ app, telefone, rotulo: "", instancia: "" });
function nova(opcoes, quantos = 0) {
  const local = localDeTeste(),
    motor = new Simulador(local, opcoes),
    g = new Garagem(local, motor, { ritmo: 5, espera: 0 });
  for (let i = 0; i < quantos; i++) g.criar({ nome: "Carro " + i, cor: "azul", whats: [zap()] });
  for (const a of g.androids) motor.apps.set(a.id, new Set(["com.whatsapp"]));
  return { local, motor, g };
}

test("limite de contas por app e telefone único na garagem", () => {
  const { g } = nova();
  const criar = (nome, whats) => g.criar({ nome, cor: "azul", whats });
  assert.throws(() => criar("A", [zap(), zap(), zap()]), /até 2 contas/);
  assert.throws(() => criar("A", [zap("business"), zap("business")]), /até 1 conta/);
  assert.throws(() => criar("A", []), /ao menos um/);
  criar("A", [zap("whatsapp", "(11) 00000-0001"), zap(), zap("business")]);
  assert.equal(g.androids[0].whats[0].telefone, "5511000000001");
  assert.throws(() => criar("B", [zap("whatsapp", "5511000000001")]), /já está em outra placa/);
  assert.throws(() => criar("a", [zap()]), /esse nome/);
  assert.throws(() => criar("C", [zap("constructor")]), /desconhecido/);
});

test("criar liga, instala e deixa pronto; o cadastro sobrevive ao reinício", async () => {
  const { g, motor, local } = nova();
  const a = g.criar({ nome: "Fusca", cor: "azul", ligar: true, whats: [zap(), zap("business")] });
  const t = await g.tarefas.get(a.id).fim;
  assert.equal(t.erro, null);
  assert.match(t.aviso, /WhatsApp Business/);
  assert.equal(g.situacao(a.id), "ligado");
  assert.ok(motor.apps.get(a.id).has("com.whatsapp"));
  const de_novo = new Garagem(local, motor);
  assert.equal(de_novo.androids[0].nome, "Fusca");
  assert.equal(de_novo.androids[0].porta, 5554);
});

test("dois pedidos simultâneos não passam do limite nem da memória", async () => {
  for (const [ram, maximo, esperado] of [
    [30000, 1, /limite atual/],
    [6000, 5, /Memória insuficiente/],
  ]) {
    const { g, motor } = nova({ ram }, 2);
    g.mudarAjustes({ maximoAbertos: maximo });
    const r = await Promise.all(g.androids.map((a) => g.ligar(a.id).fim));
    assert.equal(motor.pico, 1);
    assert.equal(r.filter((t) => t.erro).length, 1);
    assert.match(r.find((t) => t.erro).erro, esperado);
  }
});

test("abrir todos vai em grupos, desliga o que ligou e mantém o que já estava ligado", async () => {
  const { g, motor } = nova({ ram: 40000 }, 5);
  g.mudarAjustes({ maximoAbertos: 3 });
  await g.ligar("gp-02").fim;
  const r = g.abrirTodos();
  assert.throws(() => g.abrirTodos(), /em andamento/);
  await r.fim;
  assert.deepEqual(r.falhas, {});
  assert.equal(new Set(motor.abriu).size, 5);
  assert.ok(motor.pico <= 3);
  assert.deepEqual([...motor.ligados.keys()], [g.achar("gp-02").porta]);
});

test("partida do Windows liga e deixa ligado o que cabe; o resto vai em grupos; vem desativada", async () => {
  const { g, motor } = nova({}, 2);
  assert.equal(g.partida(), null);
  assert.equal(motor.ligados.size, 0);
  g.mudarAjustes({ ligarComWindows: true });
  const r = g.partida();
  assert.equal(g.partida(), null);
  await r.fim;
  assert.deepEqual(r.falhas, {});
  assert.equal(motor.ligados.size, 2);
  assert.equal(motor.abriu.length, 2);
  assert.match(g.historico.at(-1).texto, /Partida do Windows: 2 de 2/);
  const muitos = nova({}, 5);
  muitos.g.mudarAjustes({ ligarComWindows: true });
  await muitos.g.partida().fim;
  assert.equal(new Set(muitos.motor.abriu).size, 5);
  assert.ok(muitos.motor.pico <= 2);
  assert.throws(() => g.mudarAjustes({ ligarComWindows: "sim" }), R.Recusa);
});

test("prazo: conta única usa a abertura; duas contas exigem conferência de cada número", () => {
  const agora = Date.parse("2026-12-22T12:00:00Z"),
    ha = (d) => new Date(agora - d * R.DIA).toISOString();
  const um = { whats: [{ id: "1", app: "whatsapp" }], apps: { "com.whatsapp": { abertoEm: ha(4) } } };
  assert.equal(R.prazo(um, um.whats[0], R.AJUSTES, agora).restam, 10);
  um.apps["com.whatsapp"].abertoEm = ha(10);
  assert.equal(R.prazo(um, um.whats[0], R.AJUSTES, agora).nivel, "reserva");
  um.apps["com.whatsapp"].abertoEm = ha(15);
  assert.equal(R.prazo(um, um.whats[0], R.AJUSTES, agora).nivel, "vencido");
  const dois = {
    whats: [
      { id: "1", app: "whatsapp", conferidoEm: ha(2) },
      { id: "2", app: "whatsapp" },
    ],
    apps: { "com.whatsapp": { abertoEm: ha(0) } },
  };
  assert.equal(R.prazo(dois, dois.whats[0], R.AJUSTES, agora).restam, 12);
  assert.equal(R.prazo(dois, dois.whats[1], R.AJUSTES, agora).nivel, "sem");
  assert.equal(R.prazo(dois, dois.whats[1], R.AJUSTES, agora).divide, false);
});

test("só a lista de conversas conta como aberto; carregamento e telas desconhecidas não", () => {
  const ver = (t, p = "com.whatsapp") => R.situacaoDoApp(`  topResumedActivity=ActivityRecord{9 u0 ${t} t11}`, p);
  assert.equal(ver("com.whatsapp/.Main"), "não confirmou");
  assert.equal(ver("com.whatsapp/com.whatsapp.Main"), "não confirmou");
  assert.equal(ver("com.whatsapp/.registration.app.EULA"), "sem conta");
  assert.equal(ver("com.whatsapp/.home.ui.HomeActivity"), "aberto");
  assert.equal(ver("com.whatsapp/.userban.ui.BanAppealActivity"), "confira a tela");
  assert.equal(ver("com.whatsapp.w4b/com.whatsapp.HomeActivity"), "não confirmou");
  assert.equal(ver("com.whatsapp.w4b/com.whatsapp.HomeActivity", "com.whatsapp.w4b"), "aberto");
  assert.equal(R.situacaoDoApp("", "com.whatsapp"), "não confirmou");
});

test("trocar o telefone zera a conferência; o navegador não inventa datas", () => {
  const { g } = nova({}, 1),
    a = g.androids[0];
  g.editar(a.id, { whats: [{ ...a.whats[0], telefone: "11000000001", conferidoEm: "2030-01-01" }] });
  assert.equal(a.whats[0].conferidoEm, null);
  g.conferir(a.id, a.whats[0].id);
  const data = a.whats[0].conferidoEm;
  assert.ok(data);
  g.editar(a.id, { whats: [{ ...a.whats[0], rotulo: "Novo" }] });
  assert.equal(a.whats[0].conferidoEm, data);
  g.editar(a.id, { whats: [{ ...a.whats[0], telefone: "11000000002" }] });
  assert.equal(a.whats[0].conferidoEm, null);
});

test("rodízio respeita horário, prazo e não insiste em número sem conta", async () => {
  const { g } = nova({ semConta: ["gp-01"] }, 2),
    noite = Date.parse("2026-12-22T22:00:00Z");
  g.androids[0].apps = { "com.whatsapp": { abertoEm: new Date(noite - 4 * R.DIA).toISOString() } };
  assert.equal(g.rodizio(noite), null);
  g.mudarAjustes({ rodizio: { ativo: true } });
  assert.equal(g.rodizio(Date.parse("2026-12-22T15:00:00Z")), null);
  const r = g.rodizio(noite);
  assert.deepEqual(r.ids, ["gp-01"]);
  await r.fim;
  g.androids[0].tentativaEm = new Date(noite).toISOString();
  assert.equal(g.rodizio(noite + 60_000), null);
  assert.ok(g.historico.some((h) => /perdeu a conta/.test(h.texto)));
});

test("aposentar pede o nome e desligado; restaurar devolve tudo sem reaproveitar a vaga", async () => {
  const { g } = nova({}, 1),
    a = g.androids[0];
  await g.ligar(a.id).fim;
  await assert.rejects(g.aposentar(a.id, "errado"), /nome/);
  await assert.rejects(g.aposentar(a.id, a.nome), /Desligue/);
  await g.desligar(a.id).fim;
  await g.aposentar(a.id, a.nome);
  assert.equal(g.androids.length, 0);
  assert.equal(g.criar({ nome: "Outro", cor: "azul", whats: [zap()] }).id, "gp-02");
  await assert.rejects(g.restaurar("../fora"), /lixeira/);
  await g.restaurar(g.lixeira()[0].pasta);
  assert.deepEqual(
    g.androids.map((x) => x.id),
    ["gp-02", "gp-01"],
  );
  assert.notEqual(g.androids[0].porta, g.androids[1].porta);
  assert.equal(g.lixeira().length, 0);
});

test("ajustes inválidos são recusados sem alterar os atuais", () => {
  const { g } = nova();
  for (const a of [
    { alertaDias: 14 },
    { maximoAbertos: 0 },
    { rodizio: { inicio: "23:00", fim: "18:00" } },
    { minutosAbertos: "10" },
  ])
    assert.throws(() => g.mudarAjustes(a), R.Recusa);
  g.mudarAjustes({ meta: 20, invasor: 1 });
  assert.equal(g.ajustes.meta, 20);
  assert.ok(!("invasor" in g.ajustes));
});

test("texto digitado chega literal ao shell do Android", () => {
  const texto = 'a\'b; $(id) `id` && "x" \\ |',
    arg = R.comandoEntrada({ tipo: "texto", texto }).at(-1);
  if (process.platform !== "win32")
    assert.equal(execFileSync("/bin/sh", ["-c", "printf %s " + arg]).toString(), texto.replaceAll(" ", "%s"));
  for (const e of [
    { tipo: "texto", texto: "ação" },
    { tipo: "texto", texto: "x%sy" },
    { tipo: "toque", x: "1;id", y: 2 },
    { tipo: "tecla", tecla: "constructor" },
    null,
  ])
    assert.throws(() => R.comandoEntrada(e), R.Recusa);
});

test("servidor recusa outros sites, serve a tela e só reenvia quando muda", async () => {
  const { g, motor } = nova({}, 1);
  await g.ligar("gp-01").fim;
  const s = criarServidor(g, { demonstracao: true });
  await new Promise((r) => s.listen(0, "127.0.0.1", r));
  const base = "http://127.0.0.1:" + s.address().port,
    h = { "x-garage-phone": "1" };
  try {
    assert.equal((await fetch(base + "/api/painel")).status, 403);
    const pedir = (host) =>
      new Promise((ok) =>
        get(base + "/api/painel", { headers: { ...h, host } }, (r) => {
          r.resume();
          ok(r.statusCode);
        }),
      );
    assert.equal(await pedir("invalido.example.org"), 403);
    assert.equal(await pedir("painel.example.org"), 403);
    for (const p of ["/", "/estilo.css", "/app.js"]) assert.equal((await fetch(base + p)).status, 200);
    assert.equal((await fetch(base + "/../local.json")).status, 403);
    const t = await fetch(base + "/api/androids/gp-01/tela", { headers: h });
    assert.equal(t.status, 200);
    assert.equal(
      (await fetch(base + "/api/androids/gp-01/tela?marca=" + t.headers.get("x-marca"), { headers: h })).status,
      204,
    );
    const post = (c, b, method = "POST") =>
      fetch(base + c, { method, headers: h, body: typeof b === "string" ? b : JSON.stringify(b) });
    assert.equal((await post("/api/androids/gp-01/entrada", { tipo: "toque", x: 1, y: 2 })).status, 200);
    assert.equal(motor.enviados.length, 1);
    assert.equal((await post("/api/androids", "{ruim")).status, 409);
    assert.equal((await post("/api/androids/gp-99/ligar", {})).status, 409);
    assert.equal((await post("/api/androids", { nome: "Novo", cor: "verde", whats: [zap()] })).status, 200);
  } finally {
    s.closeAllConnections();
    await new Promise((r) => s.close(r));
  }
});

test("tela repousa sem plateia, miniatura não acorda e abrir a página acorda", async () => {
  const { g, motor } = nova({}, 1),
    depois = () => Date.now() + 60_000;
  await g.ligar("gp-01").fim;
  await g.repousar();
  assert.equal(motor.apagados.size, 0);
  await g.repousar(depois());
  assert.ok(motor.apagados.has("gp-01"));
  assert.equal(g.painel().androids[0].repouso, true);
  await g.tela("gp-01", true);
  assert.ok(motor.apagados.has("gp-01"));
  await g.tela("gp-01");
  assert.equal(motor.apagados.size, 0);
  await g.repousar();
  assert.equal(motor.apagados.size, 0);
  await g.repousar(depois());
  await g.entrada("gp-01", { tipo: "tecla", tecla: "inicio" });
  assert.equal(motor.apagados.size, 0);
  await g.repousar(depois());
  await g.abrir("gp-01").fim;
  assert.equal(motor.apagados.size, 0);
});

test("padrão de três vagas instala dois aplicativos uma vez e abre o comum primeiro", async () => {
  const { g, motor, local } = nova();
  const comum = R.APPS.whatsapp.pacote,
    business = R.APPS.business.pacote;
  motor.guardados.add(business);
  const instalados = [],
    abertos = [],
    instalar = motor.instalar.bind(motor);
  motor.instalar = async (a, p) => {
    instalados.push(p);
    return instalar(a, p);
  };
  motor.abrir = async (_, p) => {
    abertos.push(p);
    return "sem conta";
  };
  const a = g.criar({ nome: "Novo", cor: "azul", ligar: true });
  assert.deepEqual(
    a.whats.map((w) => w.app),
    ["whatsapp", "whatsapp", "business"],
  );
  assert.equal(new Set(a.whats.map((w) => w.id)).size, 3);
  assert.ok(a.whats.every((w) => !w.telefone && !w.instancia && !w.conferidoEm));
  assert.deepEqual(g.painel().opcoes.fichasPadrao, R.fichasPadrao());
  const t = await g.tarefas.get(a.id).fim;
  assert.equal(t.erro, null);
  assert.equal(t.aviso, null);
  assert.deepEqual(instalados, [comum, business]);
  assert.deepEqual(abertos, [comum]);
  assert.equal((await g.abrir(a.id, "business").fim).erro, null);
  assert.deepEqual(abertos, [comum, business]);
  assert.throws(() => g.abrir(a.id, "constructor"), R.Recusa);
  await g.instalarBusiness(a.id).fim;
  assert.deepEqual(instalados, [comum, business]);
  const antigo = g.criar({ nome: "Escolha", cor: "vinho", whats: [zap("whatsapp", "11000000001")] });
  g.editar(antigo.id, { cor: "gelo" });
  const recarregada = new Garagem(local, motor);
  assert.deepEqual(recarregada.achar(antigo.id).whats, antigo.whats);
  assert.equal(recarregada.achar(antigo.id).whats.length, 1);
  assert.deepEqual(recarregada.achar(a.id).whats, a.whats);
});

test("primeiro Business vem da loja, guardar atualiza a ficha e a próxima partida reutiliza só o app", async () => {
  const { g, motor } = nova();
  const business = R.APPS.business.pacote;
  const a = g.criar({ nome: "Primeiro", cor: "verde", ligar: true });
  assert.match((await g.tarefas.get(a.id).fim).aviso, /Business/);
  g.editar(a.id, { whats: a.whats.map((w, i) => (i ? w : { ...w, telefone: "11000000001" })) });
  g.conferir(a.id, a.whats[0].id);
  const contas = structuredClone(a.whats);
  assert.match((await g.guardarBusiness(a.id).fim).erro, /Play Store/);
  motor.apps.get(a.id).add(business);
  assert.equal((await g.guardarBusiness(a.id).fim).erro, null);
  assert.ok(a.apps[business].versao);
  assert.ok(g.painel().instaladores[business]);
  assert.deepEqual(a.whats, contas);
  await g.desligar(a.id).fim;
  const b = g.criar({ nome: "Segundo", cor: "gelo" });
  const rodada = g.abrirTodos([b]);
  await rodada.fim;
  assert.ok(motor.apps.get(b.id).has(business));
  assert.ok(b.whats.every((w) => !w.telefone && !w.conferidoEm));
  assert.deepEqual(a.whats, contas);
});

test("instalar só o Business preserva o WhatsApp existente", async () => {
  const { g, motor } = nova();
  const a = g.criar({ nome: "Teste", cor: "gelo" });
  await g.ligar(a.id).fim;
  const original = structuredClone(a.apps["com.whatsapp"]);
  const instalar = motor.instalar.bind(motor),
    pacotes = [];
  motor.instalar = async (android, p) => {
    pacotes.push(p);
    return instalar(android, p);
  };
  motor.guardados.add("com.whatsapp.w4b");
  assert.equal((await g.instalarBusiness(a.id).fim).erro, null);
  assert.deepEqual(pacotes, ["com.whatsapp.w4b"]);
  assert.deepEqual(a.apps["com.whatsapp"], original);
});

test("início do painel considera Androids em execução antes da primeira observação", async () => {
  const { local, g, motor } = nova({ ram: 30000 }, 2);
  g.mudarAjustes({ maximoAbertos: 1 });
  await g.ligar("gp-01").fim;
  const reiniciado = new Garagem(local, motor, { ritmo: 1 });
  const resultado = await reiniciado.ligar("gp-02").fim;
  assert.match(resultado.erro, /limite atual/);
  assert.equal(motor.pico, 1);
  assert.equal(reiniciado.situacao("gp-01"), "ligado");
});

test("ausência do APK guardado não é registrada como atualização do app instalado", async () => {
  const { g, motor } = nova({}, 1);
  await g.ligar("gp-01").fim;
  motor.guardados.clear();
  const resultado = await g.atualizarApps("gp-01").fim;
  assert.match(resultado.aviso, /Sem atualização confirmada para WhatsApp/);
  assert.equal(g.historico.at(-1).tipo, "alerta");
  assert.equal(g.historico.at(-1).texto, resultado.aviso);
  assert.ok(g.achar("gp-01").apps["com.whatsapp"].versao);
});

test("um toque durante a captura que antecede o repouso mantém o Android acordado", async () => {
  const { g, motor } = nova({}, 1);
  await g.ligar("gp-01").fim;
  const tela = motor.tela.bind(motor);
  motor.tela = async (a) => {
    await g.entrada(a.id, { tipo: "toque", x: 10, y: 15 });
    return tela(a);
  };
  await g.repousar(Date.now() + 60000);
  assert.equal(motor.enviados.length, 1);
  assert.equal(motor.apagados.size, 0);
  assert.equal(g.dormindo.size, 0);
});
