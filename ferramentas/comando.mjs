import path from "node:path";
import { readFileSync, existsSync } from "node:fs";
import { setTimeout as esperar } from "node:timers/promises";
import { carregar, gravarJson } from "../src/configuracao.mjs";

try {
  const local = carregar();
  const comando = process.argv[2];
  if (!["parar", "partida"].includes(comando)) throw Error("Comando inválido.");
  const arquivo = path.join(local.dados, "painel.pid");
  let tentativas = comando === "partida" ? 30 : 0;
  while (tentativas-- > 0 && !existsSync(arquivo)) await esperar(2000);
  if (existsSync(arquivo)) {
    const pid = Number(readFileSync(arquivo, "utf8"));
    if (!Number.isSafeInteger(pid) || pid < 1) throw Error("Verifique painel.pid.");
    gravarJson(path.join(local.dados, comando + ".json"), { pid, em: Date.now() });
    if (comando === "parar") {
      for (let i = 0; i < 20 && existsSync(arquivo); i++) await esperar(500);
      if (existsSync(arquivo)) throw Error("O painel continua ativo ou ocupado. A atualização foi interrompida.");
      console.log("Painel encerrado.");
    }
  } else if (comando === "partida") throw Error("O painel não está ativo.");
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
}
