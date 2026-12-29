import { recusar, texto, inteiro } from "../base.mjs";
export const CORES = ["azul", "amarelo", "vermelho", "verde", "laranja", "gelo", "grafite", "vinho"];
export const CARROS = [
  "Fusca",
  "Opala",
  "Chevette",
  "Kombi",
  "Brasília",
  "Maverick",
  "Corcel",
  "Monza",
  "Uno",
  "Gol",
  "Passat",
  "Santana",
  "Del Rey",
  "Escort",
  "Puma",
  "Variant",
  "Belina",
  "Caravan",
  "Parati",
  "Marajó",
];

export function validarFicha({ nome, cor }) {
  const n = texto(nome, 24, "Nome");
  if (!n) recusar("Dê um nome ao Android.");
  if (!CORES.includes(cor)) recusar("Escolha uma cor da lista.");
  return { nome: n, cor };
}

export function perfilAndroid(dados, antes) {
  const perfil = dados.perfil ?? antes?.perfil ?? "whatsapp";
  if (!["android", "whatsapp"].includes(perfil)) recusar("Perfil desconhecido.");
  if (
    perfil === "android" &&
    (antes?.whats.some((w) => w.telefone || w.rotulo || w.instancia) ||
      (dados.whats !== undefined && (!Array.isArray(dados.whats) || dados.whats.length)))
  )
    recusar("Remova as fichas preenchidas antes de mudar o perfil para Android.");
  const ramMb = dados.ramMb === undefined ? (antes?.ramMb ?? null) : dados.ramMb;
  const nucleos = dados.nucleos === undefined ? (antes?.nucleos ?? null) : dados.nucleos;
  if (ramMb !== null && !inteiro(ramMb, 1536, 8192)) recusar("Escolha entre 1536 e 8192 MB.");
  if (nucleos !== null && !inteiro(nucleos, 1, 8)) recusar("Escolha entre 1 e 8 núcleos.");
  return { perfil, ramMb, nucleos };
}

export function recursos(a, ajustes, local) {
  const ramMb = a.ramMb ?? ajustes.ramPorAndroidMb;
  const nucleos = a.nucleos ?? local.nucleos ?? 4;
  const custoMb = Math.max(ramMb, ajustes.custoPorAndroidMb + Math.max(0, ramMb - ajustes.ramPorAndroidMb));
  return { ramMb, nucleos, custoMb };
}
