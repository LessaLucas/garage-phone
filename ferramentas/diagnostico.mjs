import { diagnosticar } from "../src/diagnostico.mjs";
import { carregar } from "../src/configuracao.mjs";
let local, falha;
try {
  local = carregar();
} catch (e) {
  falha = e.message;
}
const resultado = await diagnosticar(local, { exigirPainel: process.argv.includes("--painel") });
if (falha) resultado.itens.find((i) => i.nome === "Configuração").dica = falha;
if (process.argv.includes("--json")) console.log(JSON.stringify(resultado));
else {
  console.log("GaragePhone • diagnóstico");
  for (const t of resultado.itens)
    console.log("[" + t.estado.toUpperCase() + "] " + t.nome + (t.dica ? " • " + t.dica : ""));
  console.log(
    resultado.ok
      ? "Pré-requisitos conferidos. Faça o teste com um Android sem dados reais."
      : "Corrija as pendências e execute novamente.",
  );
}
if (!resultado.ok) process.exitCode = 1;
