import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync, mkdirSync, renameSync, writeFileSync, lstatSync } from "node:fs";
import { raiz, versao } from "../src/configuracao.mjs";
import { verificar } from "./verificar.mjs";

const lista = verificar();
const pasta = path.join(raiz, "dist");
mkdirSync(pasta, { recursive: true });
if (!lstatSync(pasta).isDirectory()) throw Error("Use uma pasta dist local.");
if (!/^\d+\.\d+\.\d+$/.test(versao)) throw Error("Versão inválida.");
const nome = "GaragePhone-" + versao + ".zip",
  temporario = path.join(pasta, randomUUID() + ".zip"),
  destino = path.join(pasta, nome);
if (process.platform === "win32") execFileSync("tar.exe", ["-a", "-cf", temporario, ...lista], { cwd: raiz });
else execFileSync("zip", ["-X", "-q", temporario, ...lista], { cwd: raiz });
const hash = createHash("sha256").update(readFileSync(temporario)).digest("hex");
renameSync(temporario, destino);
writeFileSync(destino + ".sha256", hash + "  " + nome + "\n");
console.log("Pacote local dist/" + nome + " com " + lista.length + " arquivos. SHA-256 " + hash);
