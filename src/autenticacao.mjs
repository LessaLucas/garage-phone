import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { gravarJson } from "./configuracao.mjs";
import { Recusa } from "./regras.mjs";

const derivar = promisify(scrypt);
const calcular = (senha, sal) => derivar(senha, sal, 64, { N: 131072, r: 8, p: 1, maxmem: 192 * 1024 * 1024 });
export const arquivoAcesso = (local) => path.join(local.dados, "auth.json");

export async function definirSenha(local, senha) {
  if (typeof senha !== "string" || senha.trim().length < 12 || senha.length > 256)
    throw new Recusa("Use uma senha de 12 a 256 caracteres.");
  const sal = randomBytes(32).toString("hex");
  const hash = (await calcular(senha, sal)).toString("hex");
  gravarJson(arquivoAcesso(local), { versao: 1, sal, hash });
}

export function credencialValida(c) {
  return (
    c?.versao === 1 &&
    typeof c.sal === "string" &&
    typeof c.hash === "string" &&
    /^[a-f0-9]{64}$/.test(c.sal) &&
    /^[a-f0-9]{128}$/.test(c.hash)
  );
}
export class Acesso {
  #sessoes = new Map();
  #falhas = [];
  #ocupado = false;
  #anterior;
  #credencial;
  constructor(local, { duracao = 12 * 3600_000 } = {}) {
    this.arquivo = arquivoAcesso(local);
    this.duracao = duracao;
    this.atualizar();
    this.verificacao = setInterval(() => {
      try {
        this.atualizar();
      } catch {
        this.encerrar();
      }
    }, 3000).unref();
  }
  atualizar() {
    if (!existsSync(this.arquivo)) throw new Recusa("Configure a senha do administrador com npm run senha.");
    const atual = readFileSync(this.arquivo, "utf8");
    if (this.#anterior === atual) return;
    this.encerrar();
    const c = JSON.parse(atual);
    if (!credencialValida(c)) throw new Recusa("Credencial inválida. Redefina com npm run senha.");
    this.#credencial = c;
    this.#anterior = atual;
    this.#falhas = [];
  }
  async entrar(senha, host) {
    this.atualizar();
    this.#falhas = this.#falhas.filter((t) => Date.now() - t < 60_000);
    if (this.#ocupado || this.#falhas.length >= 5) return { limite: true };
    if (typeof senha !== "string" || !senha.length || senha.length > 256) return {};
    this.#ocupado = true;
    try {
      const c = this.#credencial,
        hash = await calcular(senha, c.sal);
      this.atualizar();
      if (c !== this.#credencial || !timingSafeEqual(hash, Buffer.from(c.hash, "hex"))) {
        this.#falhas.push(Date.now());
        return {};
      }
      this.#falhas = [];
      const id = randomBytes(32).toString("hex");
      while (this.#sessoes.size >= 16) this.sair(this.#sessoes.keys().next().value);
      const fim = new AbortController(),
        timer = setTimeout(() => this.sair(id), this.duracao).unref();
      this.#sessoes.set(id, { host, fim, timer });
      return { id };
    } finally {
      this.#ocupado = false;
    }
  }
  validar(id, host) {
    this.atualizar();
    const sessao = this.#sessoes.get(id);
    return sessao?.host === host ? sessao?.fim.signal : null;
  }
  sair(id) {
    const sessao = this.#sessoes.get(id);
    if (!sessao) return;
    clearTimeout(sessao.timer);
    this.#sessoes.delete(id);
    sessao.fim.abort();
  }
  encerrar() {
    for (const id of this.#sessoes.keys()) this.sair(id);
  }
  fechar() {
    clearInterval(this.verificacao);
    this.encerrar();
  }
}

export function origem(req, local) {
  const destino = (req.headers.host ?? "").toLowerCase();
  const encaminhado = req.headers["x-forwarded-host"]?.toLowerCase();
  const loopback = /^(127\.0\.0\.1|localhost)(:\d{1,5})?$/.test(destino);
  const host = encaminhado ?? destino;
  const localHost = loopback && encaminhado === undefined;
  if (!loopback && host !== destino) return null;
  if (localHost && (req.headers["x-forwarded-for"] || req.headers["x-forwarded-proto"])) return null;
  if (!localHost && (!local.enderecos.includes(host) || req.headers["x-forwarded-proto"] !== "https")) return null;
  const permitido = (localHost ? "http://" : "https://") + host;
  if (req.headers.origin && req.headers.origin !== permitido) return null;
  // Links externos podem abrir o HTML inicial. A API e os demais recursos continuam restritos.
  const paginaInicial =
    req.method === "GET" &&
    req.url?.split("?")[0] === "/" &&
    req.headers["sec-fetch-mode"] === "navigate" &&
    req.headers["sec-fetch-dest"] === "document";
  if (
    !paginaInicial &&
    req.headers["sec-fetch-site"] &&
    !["same-origin", "none"].includes(req.headers["sec-fetch-site"])
  )
    return null;
  const nome = localHost ? "gp_" + local.porta : "__Host-gp_" + local.porta;
  const id = (req.headers.cookie ?? "")
    .split(";")
    .map((v) => v.trim())
    .find((v) => v.startsWith(nome + "="))
    ?.slice(nome.length + 1);
  const cookie = (valor) =>
    nome +
    "=" +
    valor +
    "; Path=/; HttpOnly; SameSite=Strict" +
    (localHost ? "" : "; Secure") +
    (valor ? "" : "; Max-Age=0");
  return { host, id, cookie };
}
