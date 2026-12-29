import path from "node:path";
import { fileURLToPath } from "node:url";
import { lstatSync, readFileSync, readdirSync } from "node:fs";
import { raiz } from "../src/configuracao.mjs";

// Lista positiva compartilhada pelo verificador e pelo ZIP local.
const grupos = {
  "": ".gitattributes .gitignore Instalar.cmd LICENSE README.md SECURITY.md CONTRIBUTING.md package.json package-lock.json eslint.config.js local.exemplo.json",
  src: "apk.mjs autenticacao.mjs base.mjs configuracao.mjs diagnostico.mjs emulador.mjs garagem.mjs motor.mjs portas.mjs regras.mjs servidor.mjs",
  "src/perfis": "android.mjs whatsapp.mjs",
  publico: "app.js estilo.css icone.svg index.html transmissao.js",
  ferramentas:
    "atualizar.ps1 comando.mjs configurar.mjs diagnostico.mjs diagnostico.ps1 instalar-windows.ps1 pacote.mjs preparacao.ps1 senha.mjs tarefa.ps1 verificar.mjs windows.ps1",
  testes:
    "acesso.test.mjs armazenamento.test.mjs controle.test.mjs demo.mjs garagem.test.mjs motor.test.mjs navegador.mjs perfis.test.mjs simulador.mjs tela-android.mjs windows.ps1",
  docs: "instalacao-windows.md servidor.md acesso-remoto.md whatsapp.md operacao.md homologacao.md",
  "docs/imagens": "vagas.png controle.png novo-android.png login.png",
};
export const arquivos = Object.entries(grupos)
  .flatMap(([dir, nomes]) => nomes.split(" ").map((n) => path.posix.join(dir, n)))
  .sort();
const sinais = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /(?:^|\s)(?:api[_-]?key|access[_-]?token|password|secret)\s*[=:]\s*["'][^"']{10,}["']/i,
  /\b(?:gh[pousr]_[A-Za-z0-9]{25,}|github_pat_[A-Za-z0-9_]{30,})\b/,
  /[a-z]:[\\/]+users[\\/]+[^\\/\s]+[\\/]+|\/Users\/[^/\s]+\//i,
  /\bdesktop-[a-z0-9]{5,}\b|\.tail[a-f0-9]{5,}\.ts\.net/i,
];
export function verificar(base = raiz) {
  const problemas = [];
  for (const dir of Object.keys(grupos)) {
    if (dir && !lstatSync(path.join(base, dir)).isDirectory()) throw Error("Pasta ausente ou indireta: " + dir);
    for (const item of readdirSync(path.join(base, dir))) {
      const p = path.posix.join(dir, item);
      if (
        !dir &&
        [
          ".git",
          "node_modules",
          "dist",
          "local.json",
          ".DS_Store",
          ".vscode",
          ".idea",
          "test-results",
          "coverage",
        ].includes(item)
      )
        continue;
      if (item === ".DS_Store" || Object.hasOwn(grupos, p) || arquivos.includes(p)) continue;
      problemas.push("Arquivo fora da lista do pacote: " + p);
    }
  }
  for (const p of arquivos) {
    const origem = path.join(base, p);
    const info = lstatSync(origem, { throwIfNoEntry: false });
    if (!info?.isFile() || info.size === 0) {
      problemas.push("Arquivo ausente ou indireto: " + p);
      continue;
    }
    if (p.endsWith(".png")) continue;
    const texto = readFileSync(origem, "utf8");
    if (sinais.some((re) => re.test(texto))) problemas.push("Revise possíveis dados privados em " + p);
    if (p.endsWith(".md")) {
      for (const [, link] of texto.matchAll(/\]\(([^)]+)\)/g)) {
        if (
          !link.startsWith("https:") &&
          !link.startsWith("http:") &&
          !link.startsWith("#") &&
          !arquivos.includes(path.posix.join(path.posix.dirname(p), link.split("#")[0]))
        )
          problemas.push("Link local incorreto em " + p + ": " + link);
      }
    }
  }
  if (problemas.length) throw Error(problemas.join("\n"));
  return arquivos;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    console.log(verificar().length + " arquivos conferidos para distribuição local.");
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
}
