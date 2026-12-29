// Motor de mentira: mesmo contrato do real, sem Android nem Windows.
import { inicio } from "./tela-android.mjs";
import { rmSync, mkdirSync, mkdtempSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { esperar } from "../src/motor.mjs";
import { Recusa } from "../src/regras.mjs";

export class Simulador {
  simulado = true;
  inicio = new Set();
  toques = new Map();
  constructor(local, { ram = 9600, partida = 0, semConta = [] } = {}) {
    Object.assign(this, { local, ram, partida, semConta: new Set(semConta) });
    this.ligados = new Map();
    this.pico = 0;
    this.apps = new Map();
    this.guardados = new Set(["com.whatsapp"]);
    this.enviados = [];
    this.abriu = [];
    this.apagados = new Set();
  }
  async conectados() {
    return new Map([...this.ligados.keys()].map((p) => [p, "device"]));
  }
  async pronto(a) {
    return this.ligados.has(a.porta) && Date.now() >= this.ligados.get(a.porta);
  }
  async prepararAvd() {}
  iniciar(a) {
    if (a.perfil === "android") this.inicio.add(a.id);
    this.ligados.set(a.porta, Date.now() + this.partida);
    this.pico = Math.max(this.pico, this.ligados.size);
    return () => null;
  }
  async desligar(a) {
    await esperar(this.partida / 4);
    this.ligados.delete(a.porta);
  }
  async versao(a, p) {
    return this.apps.get(a.id)?.has(p) ? "2.26.40.12" : null;
  }
  async instaladores(p) {
    return this.guardados.has(p) ? [p] : [];
  }
  async instalar(a, p) {
    if (!this.guardados.has(p)) return false;
    await esperar(this.partida / 3);
    this.apps.set(a.id, (this.apps.get(a.id) ?? new Set()).add(p));
    return true;
  }
  async guardarInstalador(a, p) {
    if (!this.apps.get(a.id)?.has(p)) throw new Recusa("O app não está instalado neste Android.");
    this.guardados.add(p);
  }
  async baixarWhatsapp() {
    await esperar(this.partida);
  }
  async abrirPlay() {}
  async abrirLoja() {}
  async instalarAvulso() {
    await esperar(this.partida / 3);
  }
  async assentar() {}
  async abrir(a) {
    await esperar(this.partida / 4);
    this.abriu.push(a.id);
    this.inicio.delete(a.id);
    return this.semConta.has(a.id) ? "sem conta" : "aberto";
  }
  async dormir(a) {
    this.apagados.add(a.id);
  }
  async acordar(a) {
    this.apagados.delete(a.id);
  }
  async entrada(a, c) {
    this.enviados.push([a.id, ...c]);
    if (this.enviados.length > 100) this.enviados.shift();
    if (c.at(-1) === "3" && c.includes("keyevent")) this.inicio.add(a.id);
    this.toques.set(a.id, Date.now());
  }
  async maquina() {
    return {
      ramLivreMb: this.ram - this.ligados.size * 3500,
      ramTotalMb: 16280,
      cpu: 0.12 + this.ligados.size * 0.14,
      discoLivreGb: 383,
    };
  }
  async tamanhoGb() {
    return 3.1;
  }
  async guardar(id, f) {
    const pasta = `${id}_${Date.now()}`;
    mkdirSync(path.join(this.local.lixeira, pasta), { recursive: true });
    writeFileSync(path.join(this.local.lixeira, pasta, "ficha.json"), JSON.stringify(f));
    return pasta;
  }
  async restaurar(pasta) {
    const p = path.join(this.local.lixeira, pasta);
    renameSync(path.join(p, "ficha.json"), path.join(p, "restaurada.json"));
  }
  async tela(a) {
    const semConta = this.semConta.has(a.id),
      h = new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
    const linhas = ["Atendimento", "Equipe", "Loja", "Entregas", "Pedidos", "Suporte"]
      .map(
        (n, i) =>
          `<circle cx="76" cy="${330 + i * 132}" r="40" fill="hsl(${i * 57} 35% 62%)"/><text x="140" y="${320 + i * 132}" font-size="31" font-weight="600">${n}</text><text x="140" y="${360 + i * 132}" font-size="26" fill="#667">Bom dia! Pode me explicar melhor?</text>`,
      )
      .join("");
    return {
      tipo: "image/svg+xml",
      dados: Buffer.from(
        `<svg xmlns="http://www.w3.org/2000/svg" width="720" height="1280" font-family="Helvetica"><rect width="720" height="1280" fill="#fff"/><text x="36" y="44" font-size="25">${h}</text>` +
          (this.inicio.has(a.id)
            ? inicio(h, Date.now() - this.toques.get(a.id) < 1200)
            : semConta
              ? `<circle cx="360" cy="430" r="110" fill="#25d366"/><text x="360" y="720" font-size="46" text-anchor="middle">Boas-vindas ao WhatsApp</text><rect x="50" y="1130" width="620" height="84" rx="42" fill="#1fa855"/><text x="360" y="1183" font-size="30" fill="#fff" text-anchor="middle">Concordar e continuar</text>`
              : `<text x="36" y="130" font-size="46" font-weight="700" fill="#1a8f4a">WhatsApp</text><rect x="36" y="170" width="648" height="78" rx="39" fill="#f0f2f5"/><text x="80" y="220" font-size="28" fill="#667">Pesquisar</text>${linhas}`) +
          "</svg>",
      ),
    };
  }
}

const pastas = new Set();
process.on("exit", () => {
  for (const p of pastas) rmSync(p, { recursive: true, force: true, maxRetries: 3 });
});
export function localDeTeste() {
  const p = mkdtempSync(path.join(tmpdir(), "garage-phone-test-"));
  pastas.add(p);
  return {
    porta: 0,
    enderecos: [],
    dados: path.join(p, "dados"),
    lixeira: path.join(p, "lixeira"),
    avds: p,
    lerDados: () => JSON.parse(readFileSync(path.join(p, "dados", "garage-phone.json"), "utf8")),
  };
}
