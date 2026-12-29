import assert from "node:assert/strict";
import test from "node:test";
import path from "node:path";
import { readdirSync, writeFileSync } from "node:fs";
import { Garagem } from "../src/garagem.mjs";
import { Recusa, proximaVaga, dentroDoHorario, normalizarTelefone } from "../src/regras.mjs";
import { Simulador, localDeTeste } from "./simulador.mjs";

function ambiente(opcoes = {}, valores = {}) {
  const local = { ...localDeTeste(), prefixo: "gp-0123456789ab-", reservaDiscoGb: 8, ...valores };
  const motor = new Simulador(local, opcoes);
  const g = new Garagem(local, motor, { ritmo: 1, espera: 0 });
  const criar = (nome = "Teste", dados = {}) => g.criar({ nome, cor: "gelo", perfil: "android", ...dados });
  return { g, local, motor, criar };
}

test("Android padrão não instala nem abre mensageiros, mesmo em uma rodada mista", async () => {
  const { g, motor, local, criar } = ambiente({ ram: 30000 });
  const a = criar("Lago", { ramMb: 3072, nucleos: 2, ligar: true });
  assert.equal((await g.tarefas.get(a.id).fim).erro, null);
  assert.deepEqual(a.whats, []);
  assert.deepEqual(a.apps, {});
  assert.equal(motor.apps.size, 0);
  assert.throws(() => g.abrir(a.id), Recusa);
  assert.throws(() => g.atualizarApps(a.id), Recusa);
  await assert.rejects(g.abrirPlay(a.id, "whatsapp"), Recusa);
  await g.abrirPlay(a.id);
  const b = criar("Azul", { perfil: "whatsapp", whats: [{ app: "whatsapp" }] });
  await g.abrirTodos().fim;
  assert.deepEqual(motor.abriu, [b.id]);
  assert.equal(g.painel().androids[0].proxima, null);
  const recarregada = new Garagem(local, motor).painel().androids[0];
  assert.equal(recarregada.recursos.ramMb, 3072);
  assert.equal(recarregada.recursos.nucleos, 2);
  assert.match(a.id, /^gp-0123456789ab-01$/);
});

test("mudança de perfil não descarta uma ficha preenchida e preserva o aparelho", () => {
  const { g, criar } = ambiente();
  const a = criar();
  for (const dados of [
    { ramMb: 500 },
    { ramMb: 9000 },
    { nucleos: 0 },
    { nucleos: "2" },
    { perfil: "outro" },
    { whats: [{ app: "whatsapp" }] },
  ])
    assert.throws(() => g.editar(a.id, dados), Recusa);
  g.editar(a.id, { perfil: "whatsapp" });
  assert.equal(a.whats.length, 3);
  g.editar(a.id, { whats: [{ app: "whatsapp", telefone: "+12025550100" }] });
  const antes = structuredClone(a);
  assert.throws(() => g.editar(a.id, { perfil: "android", whats: [] }), /Remova/);
  assert.deepEqual(a, antes);
  g.editar(a.id, { whats: [{ app: "whatsapp" }] });
  g.editar(a.id, { perfil: "android" });
  assert.equal(a.id, antes.id);
  assert.equal(a.porta, antes.porta);
  assert.deepEqual(a.whats, []);
});

test("não herda prazo automático do telefone anterior", () => {
  const { g, criar } = ambiente();
  const a = criar("Teste", { perfil: "whatsapp", whats: [{ app: "whatsapp", telefone: "11000000000" }] });
  a.apps["com.whatsapp"] = { versao: "1", situacao: "aberto", abertoEm: new Date().toISOString() };
  g.editar(a.id, { whats: [{ ...a.whats[0], telefone: "11000000001" }] });
  assert.deepEqual(a.apps["com.whatsapp"], { versao: "1" });
  assert.equal(g.painel().androids[0].whats[0].prazo.nivel, "sem");
  assert.equal(normalizarTelefone("+1 (202) 555-0100"), "12025550100");
  assert.throws(() => normalizarTelefone("abc"), Recusa);
});

test("reserva de disco e RAM específica são conferidas na partida", async () => {
  const { g, motor, criar } = ambiente({ ram: 7500 });
  const a = criar("Grande", { ramMb: 8192 });
  assert.match((await g.ligar(a.id).fim).erro, /Memória insuficiente/);
  g.editar(a.id, { ramMb: null });
  const medir = motor.maquina.bind(motor);
  for (const discoLivreGb of [null, 7.5]) {
    motor.maquina = async () => ({ ...(await medir()), discoLivreGb });
    assert.match((await g.ligar(a.id).fim).erro, /Espaço livre/);
  }
  assert.equal(motor.ligados.size, 0);
  motor.maquina = medir;
  assert.equal((await g.ligar(a.id).fim).erro, null);
  await g.medir();
  assert.equal(g.painel().cabemMais, 0);
  await g.desligar(a.id).fim;
  assert.equal(g.painel().cabemMais, 1);
});

test("porta ou identidade ocupada impede agir no aparelho alheio", async () => {
  const { g, motor, criar } = ambiente();
  motor.ligados.set(5554, 0);
  await g.observar();
  const a = criar();
  assert.equal(a.porta, 5556);
  motor.portasLivres = async () => false;
  assert.match((await g.ligar(a.id).fim).erro, /Porta/);
  motor.ligados.set(a.porta, 0);
  motor.corresponde = async () => false;
  await g.observar();
  assert.equal(g.situacao(a.id), "desligado");
  assert.match((await g.ligar(a.id).fim).erro, /identidade/);
  assert.throws(() => g.desligar(a.id), Recusa);
  await assert.rejects(g.aposentar(a.id, a.nome), Recusa);
  assert.equal(motor.ligados.size, 2);
  assert.throws(
    () =>
      proximaVaga(
        [],
        [],
        "gp-",
        Array.from({ length: 64 }, (_, i) => 5554 + 2 * i),
      ),
    Recusa,
  );
});

test("trava do catálogo impede partida simultânea com a aposentadoria", async () => {
  const { g, criar } = ambiente(),
    a = criar();
  const movimento = g.aposentar(a.id, a.nome);
  assert.throws(() => g.ligar(a.id), Recusa);
  assert.throws(() => criar("Teste 2"), Recusa);
  await movimento;
  const pasta = g.lixeira()[0].pasta;
  const restaurando = g.restaurar(pasta);
  await assert.rejects(g.restaurar(pasta), Recusa);
  await restaurando;
  assert.equal(g.androids.length, 1);
  assert.equal(g.lixeira().length, 0);
});

test("falha ao salvar não deixa ficha ou edição fantasma", () => {
  const { g, criar } = ambiente();
  const a = criar();
  g.salvar = () => {
    throw Error("sem espaço");
  };
  assert.throws(() => criar("Novo"), /sem espaço/);
  assert.throws(() => g.editar(a.id, { nome: "Alterado" }), /sem espaço/);
  assert.equal(a.nome, "Teste");
  assert.equal(g.androids.length, 1);
});

test("outro catálogo ou identificador inválido nunca vira caminho de AVD", () => {
  const { g, criar, local, motor } = ambiente();
  criar();
  g.salvar();
  assert.throws(() => new Garagem({ ...local, prefixo: "gp-diferente-" }, motor), Recusa);
  const dados = local.lerDados();
  dados.androids[0].id = "../fora";
  writeFileSync(g.arquivo, JSON.stringify(dados));
  assert.throws(() => new Garagem(local, motor), Recusa);
  assert.deepEqual(readdirSync(path.dirname(g.arquivo)).sort(), ["garage-phone.json", "historico.jsonl"]);
});

test("janela de rodízio usa o fuso escolhido", () => {
  const agora = Date.parse("2026-03-01T14:15:00Z"),
    janela = { inicio: "11:00", fim: "12:00" };
  assert.ok(dentroDoHorario(janela, agora, "America/Sao_Paulo"));
  assert.ok(!dentroDoHorario(janela, agora, "UTC"));
});

test("rodada calcula grupos por memória personalizada e isola o aparelho grande demais", async () => {
  const { g, motor, criar } = ambiente({ ram: 9500 });
  g.mudarAjustes({ maximoAbertos: 4 });
  const grande = criar("Incompatível", { ramMb: 8192 });
  criar("Muito uso", { ramMb: 4096 });
  criar("Padrão");
  const r = g.abrirTodos();
  await r.fim;
  assert.equal(r.feitos.length, 2);
  assert.deepEqual(Object.keys(r.falhas), [grande.id]);
  assert.equal(motor.pico, 1);
  assert.equal(motor.ligados.size, 0);
});
test("rodada não encerra um aparelho que foi ligado por fora quando chegou sua vez", async () => {
  const { g, motor, criar } = ambiente({ ram: 32000 });
  const a = criar(),
    b = criar("Fora");
  const iniciar = motor.iniciar.bind(motor);
  motor.iniciar = (x) => {
    const fim = iniciar(x);
    if (x.id === a.id) motor.ligados.set(b.porta, 0);
    return fim;
  };
  const r = g.abrirTodos(g.androids, "rodízio");
  await r.fim;
  assert.deepEqual(r.falhas, {});
  assert.deepEqual([...motor.ligados.keys()], [b.porta]);
});
test("interromper uma rodada impede novas partidas", async () => {
  const { g, motor, criar } = ambiente({ ram: 32000, partida: 40 });
  g.mudarAjustes({ maximoAbertos: 1 });
  criar("Um");
  criar("Dois");
  criar("Três");
  const r = g.abrirTodos();
  for (let i = 0; i < 200 && !motor.ligados.size; i++) await new Promise((ok) => setTimeout(ok, 1));
  assert.equal(motor.ligados.size, 1);
  g.pararRodada();
  await r.fim;
  assert.equal(r.feitos.length, 1);
  assert.equal(motor.ligados.size, 0);
  assert.ok(!r.ativa);
});
