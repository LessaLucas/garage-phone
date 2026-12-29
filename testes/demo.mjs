// Ambiente local descartável. Sempre usa o simulador e uma pasta temporária.
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { once } from "node:events";
import { Garagem } from "../src/garagem.mjs";
import { criarServidor } from "../src/servidor.mjs";
import { versao } from "../src/configuracao.mjs";
import { Simulador, localDeTeste } from "./simulador.mjs";

export async function demonstrar({ porta = 0, partida = 1600 } = {}) {
  const local = { ...localDeTeste(), porta, versao, enderecos: [], nucleos: 4 };
  const motor = new Simulador(local, { partida, ram: 14700, semConta: ["gp-03"] });
  motor.guardados.add("com.whatsapp.w4b");
  const g = new Garagem(local, motor, { ritmo: 300, espera: 500 });
  const ha = (d) => new Date(Date.now() - d * 86_400_000).toISOString();
  const conta = (app, rotulo, final) => ({ app, rotulo, telefone: "110000000" + final });
  const f = g.criar({
    nome: "Fusca",
    cor: "azul",
    whats: [conta("whatsapp", "Loja", "01"), conta("business", "Suporte", "02")],
  });
  const o = g.criar({ nome: "Opala", cor: "vinho", perfil: "android", ramMb: 3072 });
  g.criar({ nome: "Kombi", cor: "laranja" });
  const b = g.criar({
    nome: "Brasília",
    cor: "amarelo",
    whats: [
      conta("whatsapp", "Equipe A", "03"),
      conta("whatsapp", "Equipe B", "04"),
      conta("business", "Pedidos", "05"),
    ],
  });
  const u = g.criar({ nome: "Uno", cor: "verde", perfil: "android", nucleos: 2 });
  for (const a of [f, b]) {
    motor.apps.set(a.id, new Set(["com.whatsapp", "com.whatsapp.w4b"]));
    for (const pacote of motor.apps.get(a.id))
      a.apps[pacote] = { versao: "2.26.1", abertoEm: ha(a === f ? 0.4 : 11.2), situacao: "aberto" };
  }
  b.whats[0].conferidoEm = ha(6);
  b.whats[1].conferidoEm = ha(11.2);
  g.mudarAjustes({ maximoAbertos: 3 });
  for (const a of [f, o]) motor.ligados.set(a.porta, 0);
  motor.inicio.add(o.id);
  motor.inicio.add(u.id);
  g.salvar();
  await Promise.all([g.medir(), g.observar(), g.medirDisco()]);
  const servidor = criarServidor(g, { demonstracao: true });
  servidor.listen(porta, "127.0.0.1");
  await once(servidor, "listening");
  const parar = g.iniciar();
  servidor.on("close", parar);
  return { servidor, g, local, motor, url: "http://127.0.0.1:" + servidor.address().port };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { url } = await demonstrar({ porta: Number(process.env.PORTA ?? 8794) });
    console.log("GaragePhone • demonstração em " + url + "\nDados fictícios. Pressione Ctrl+C para sair.");
    for (const sinal of ["SIGINT", "SIGTERM"]) process.once(sinal, () => process.exit(0));
  } catch (e) {
    console.error(
      e.code === "EADDRINUSE" ? "A porta da demonstração está em uso. Defina PORTA e tente novamente." : e.message,
    );
    process.exitCode = 1;
  }
}
