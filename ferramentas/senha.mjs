import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { carregar, prepararPastas } from "../src/configuracao.mjs";
import { definirSenha } from "../src/autenticacao.mjs";
import { Recusa } from "../src/regras.mjs";

async function escolher() {
  if (!process.stdin.isTTY)
    throw new Recusa("Execute em um terminal interativo. A senha não é aceita por argumento.");
  const local = prepararPastas(carregar());
  const saida = new Writable({
    write(_chunk, _enc, pronto) {
      pronto();
    },
  });
  const rl = createInterface({ input: process.stdin, output: saida, terminal: true, historySize: 0 });
  const cancelar = new AbortController();
  rl.on("SIGINT", () => cancelar.abort());
  const ler = async (mensagem) => {
    process.stdout.write(mensagem);
    try {
      return await rl.question("", { signal: cancelar.signal });
    } finally {
      process.stdout.write("\n");
    }
  };
  try {
    const senha = await ler("Nova senha de administrador (12 a 256 caracteres): ");
    if (senha !== (await ler("Repita a senha: "))) throw new Recusa("As senhas são diferentes.");
    await definirSenha(local, senha);
    console.log("Senha salva. Entre novamente no GaragePhone.");
  } finally {
    rl.close();
  }
}
escolher().catch((e) => {
  console.error(e instanceof Recusa ? e.message : "Não foi possível definir a senha.");
  process.exitCode = 1;
});
