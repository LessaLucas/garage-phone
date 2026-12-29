/* global document,innerHeight */
import assert from "node:assert/strict";
import { once } from "node:events";
import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { chromium, webkit } from "playwright-core";
import { demonstrar } from "./demo.mjs";
import { Acesso, definirSenha } from "../src/autenticacao.mjs";
import { criarServidor } from "../src/servidor.mjs";

const motor = process.env.GP_BROWSER === "webkit" ? webkit : chromium;
const browser = await motor.launch(
  process.env.GP_BROWSER_PATH
    ? { executablePath: process.env.GP_BROWSER_PATH }
    : motor === chromium
      ? { channel: "chrome" }
      : {},
);
const demo = await demonstrar({ partida: 40 });
const erros = [];
const abrir = async (width, height, cor = "light") => {
  const pagina = await browser.newPage({
    viewport: { width, height },
    colorScheme: cor,
    reducedMotion: "reduce",
    hasTouch: width < 1024,
  });
  pagina.setDefaultTimeout(7000);
  pagina.on("pageerror", (e) => {
    console.error(e.message);
    erros.push(e.message);
  });
  await pagina.route("**/*", (r) =>
    new URL(r.request().url()).origin === demo.url ||
    new URL(r.request().url()).origin.startsWith("http://127.0.0.1:")
      ? r.continue()
      : r.abort(),
  );
  return pagina;
};
const botao = (p, name) => p.getByRole("button", { name, exact: true });
const link = (p, name) => p.getByRole("link", { name, exact: true });
async function layout(p, nome) {
  const problemas = await p.evaluate(() => {
    const resultado = [];
    for (const el of document.querySelectorAll(
      "html,dialog,#abas,.placa,.item,.filtros,.vaga,.linhaZap,.perfis,.ficha,.bloco",
    )) {
      if (el.clientWidth && el.scrollWidth - el.clientWidth > 2)
        resultado.push([el.id || el.className || el.tagName, el.clientWidth, el.scrollWidth]);
    }
    return resultado;
  });
  assert.deepEqual(problemas, [], nome + " " + JSON.stringify(problemas));
}
async function foto(p, nome) {
  if (!process.env.GP_FOTOS) return;
  mkdirSync(process.env.GP_FOTOS, { recursive: true });
  await p.screenshot({ path: process.env.GP_FOTOS + "/" + nome + ".png", fullPage: true });
}
try {
  for (const [width, height, theme] of [
    [1440, 960, "light"],
    [768, 1024, "dark"],
    [390, 844, "light"],
    [320, 720, "dark"],
  ]) {
    const p = await abrir(width, height, theme);
    await p.goto(demo.url);
    await p.locator(".vaga .ligado img[src]").first().waitFor();
    await p.waitForFunction(() =>
      [...document.querySelectorAll(".vaga .ligado img")].every(
        (el) => el.getBoundingClientRect().top >= innerHeight || el.naturalWidth > 0,
      ),
    );
    await layout(p, "Vagas " + width);
    await foto(p, "vagas-" + width);
    await botao(p, "Novo Android").click();
    await p.getByRole("dialog").waitFor();
    assert.equal(await p.locator(".linhaZap").count(), 3);
    await layout(p, "Cadastro " + width);
    await foto(p, "criar-" + width);
    await p.locator('input[value="android"]').check();
    assert.equal(await p.locator(".linhaZap:visible").count(), 0);
    await botao(p, "Cancelar").click();
    for (const titulo of ["Números", "Rodízio", "Histórico", "Ajustes", "Vagas"]) {
      await link(p, titulo).click();
      await p.locator("main h1").filter({ hasText: titulo }).waitFor();
      await layout(p, titulo + " " + width);
    }
    const busca = p.getByLabel("Buscar Android");
    await busca.fill("brasilia");
    assert.equal(await p.locator("article.vaga:visible").count(), 1);
    await busca.clear();
    await p.getByLabel("Filtrar aparelhos").selectOption("android");
    assert.equal(await p.locator("article.vaga:visible").count(), 2);
    await p.getByLabel("Filtrar aparelhos").selectOption("");
    await link(p, "Fusca").click();
    await p.locator(".palco img[src]").waitFor();
    await layout(p, "Detalhe " + width);
    await foto(p, "controle-" + width);
    if (width === 390) await p.locator(".palco .vidro").tap();
    else await p.locator(".palco .vidro").click();
    await p.getByLabel("Texto para o Android").fill("Teste 123");
    await Promise.all([
      p.waitForResponse((r) => r.url().endsWith("/entrada") && r.request().postDataJSON().tipo === "texto"),
      botao(p, "Enviar").click(),
    ]);
    assert.ok(demo.motor.enviados.some((cmd) => cmd.includes("tap")));
    assert.ok(demo.motor.enviados.at(-1).includes("text"));
    await p.close();
    console.log("Layout e controle OK", width, theme);
  }
  const p = await abrir(390, 844);
  await p.goto(demo.url);
  await botao(p, "Novo Android").click();
  await p.locator("#nome-android").fill("Corsa");
  await p.locator('input[value="android"]').check();
  await p.getByLabel("Memória (MB)").fill("2560");
  await p.getByLabel("Núcleos").fill("3");
  await botao(p, "Criar Android").click();
  await link(p, "Corsa").click();
  await p.locator(".palco img[src]").waitFor();
  assert.equal(await botao(p, "Abrir WhatsApps").count(), 0);
  await botao(p, "Editar").click();
  await p.locator("#nome-android").fill("Corsa 2");
  await botao(p, "Salvar").click();
  await p.locator("main h1").filter({ hasText: "Corsa 2" }).waitFor();
  await botao(p, "Instalar APK").click();
  await p
    .locator("input[type=file]")
    .setInputFiles({
      name: "simulado.apk",
      mimeType: "application/vnd.android.package-archive",
      buffer: Buffer.from([80, 75, 3, 4, 1, 2, 3]),
    });
  await botao(p.getByRole("dialog"), "Instalar APK").click();
  await p.getByText("Instalação simulada.").waitFor();
  await botao(p, "Desligar").click();
  await botao(p, "Aposentar Android").click();
  await p.getByRole("dialog").locator("input").fill("Corsa 2");
  await botao(p, "Aposentar").click();
  await link(p, "Ajustes").click();
  await botao(p, "Restaurar").click();
  await p.getByText("Corsa 2 voltou para a garagem.").waitFor();
  await link(p, "Vagas").click();
  await link(p, "Corsa 2").waitFor();
  await botao(p, "Novo Android").click();
  assert.equal(
    await p.locator("dialog input[type=checkbox]").isChecked(),
    true,
    "a memória precisa ser atualizada após desligar",
  );
  await p.locator("#nome-android").fill("Tucson");
  await p.locator("input[type=tel]").first().fill("11000000009");
  await botao(p, "Criar Android").click();
  await link(p, "Tucson").click();
  await p.locator(".palco img[src]").waitFor();
  await botao(p, "Conferi agora").click();
  await p.getByText("Conferência registrada.").waitFor();
  await link(p, "Números").click();
  await link(p, "Tucson").waitFor();
  await p.close();
  console.log("Criação, edição, APK, desligamento, lixeira, restauração e fichas OK");

  const senha = randomBytes(24).toString("hex");
  await definirSenha(demo.local, senha);
  const acesso = new Acesso(demo.local);
  const s = criarServidor(demo.g, { acesso });
  try {
    s.listen(0, "127.0.0.1");
    await once(s, "listening");
    const auth = await abrir(1280, 820);
    await auth.goto("http://127.0.0.1:" + s.address().port);
    await auth.locator("#senha").waitFor();
    await foto(auth, "login");
    await auth.locator("#senha").fill(senha);
    await botao(auth, "Entrar").click();
    await link(auth, "Fusca").waitFor();
    await auth.reload();
    await botao(auth, "Sair").click();
    await auth.locator("#senha").waitFor();
    assert.equal(await auth.locator(".vaga").count(), 0);
    await auth.locator("#senha").fill(senha);
    await botao(auth, "Entrar").click();
    await link(auth, "Ajustes").click();
    await auth.locator("main h1").filter({ hasText: "Ajustes" }).waitFor();
    await auth.close();
    console.log("Entrada, cookie, recarga e saída OK");
  } finally {
    s.closeAllConnections();
    s.close();
    acesso.fechar();
  }
  assert.deepEqual(erros, []);
} finally {
  await browser.close();
  demo.servidor.closeAllConnections();
  demo.servidor.close();
}
