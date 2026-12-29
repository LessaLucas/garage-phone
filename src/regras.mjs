// Regras puras: nada aqui lê disco, rede ou relógio sem receber por parâmetro.
import { LIMITE_DIAS, recusar, inteiro, hora } from "./base.mjs";
export { DIA, LIMITE_DIAS, Recusa } from "./base.mjs";
export * from "./perfis/android.mjs";
export * from "./perfis/whatsapp.mjs";

export const AJUSTES = {
  meta: 15,
  maximoAbertos: 2,
  minutosAbertos: 10,
  alertaDias: 10,
  ramPorAndroidMb: 2048,
  custoPorAndroidMb: 3500,
  ramReservadaMb: 2000,
  ligarComWindows: false,
  rodizio: { ativo: false, intervaloDias: 3, inicio: "18:30", fim: "23:00" },
};

export function validarAjustes(novo, atual = AJUSTES) {
  const a = { ...atual, ...novo, rodizio: { ...atual.rodizio, ...novo?.rodizio } };
  if (!inteiro(a.meta, 1, 60)) recusar("A meta vai de 1 a 60 WhatsApps.");
  if (!inteiro(a.maximoAbertos, 1, 15)) recusar("Androids abertos juntos: de 1 a 15.");
  if (!inteiro(a.minutosAbertos, 1, 240)) recusar("Tempo aberto: de 1 a 240 minutos.");
  if (!inteiro(a.alertaDias, 1, LIMITE_DIAS - 1)) recusar("O alerta precisa vir antes do 14º dia.");
  if (!inteiro(a.ramPorAndroidMb, 1536, 8192)) recusar("Memória do Android: de 1536 a 8192 MB.");
  if (!inteiro(a.custoPorAndroidMb, 1000, 16000)) recusar("Custo real por Android: de 1000 a 16000 MB.");
  if (!inteiro(a.ramReservadaMb, 500, 64000)) recusar("Memória reservada: de 500 a 64000 MB.");
  if (typeof a.ligarComWindows !== "boolean") recusar("Escolha se os Androids ligam com o Windows.");
  const r = a.rodizio;
  if (typeof r.ativo !== "boolean" || !inteiro(r.intervaloDias, 1, 10)) recusar("O rodízio vai de 1 a 10 dias.");
  if (!hora(r.inicio) || !hora(r.fim) || r.inicio >= r.fim)
    recusar("No rodízio, o início precisa vir antes do fim.");
  return Object.fromEntries(
    Object.keys(AJUSTES).map((k) => [
      k,
      k === "rodizio" ? { ativo: r.ativo, intervaloDias: r.intervaloDias, inicio: r.inicio, fim: r.fim } : a[k],
    ]),
  );
}

export function proximaVaga(androids, reservados = [], prefixo = "gp-", ocupadas = []) {
  const ids = new Set([...androids.map((a) => a.id), ...reservados]),
    portas = new Set([...androids.map((a) => a.porta), ...ocupadas]);
  let n = 1,
    porta = 5554;
  while (ids.has(prefixo + String(n).padStart(2, "0"))) n++;
  // O emulador usa a porta par no console e a seguinte no adb.
  while (portas.has(porta)) porta += 2;
  if (porta > 5680) recusar("Não há mais portas livres para Androids.");
  return { id: prefixo + String(n).padStart(2, "0"), porta };
}

export function dentroDoHorario({ inicio, fim }, agora, fuso = "America/Sao_Paulo") {
  const h = new Date(agora).toLocaleTimeString("en-GB", { timeZone: fuso, hour: "2-digit", minute: "2-digit" });
  return h >= inicio && h < fim;
}

// Respeita o custo de cada ficha mesmo em lotes com quantidades de RAM diferentes.
export function planejarGrupos(lista, limite, memoria, custo) {
  const grupos = [],
    semVaga = [];
  let usado = 0,
    grupo = [];
  for (const a of lista) {
    const mb = custo(a);
    if (limite < 1 || mb > memoria) {
      semVaga.push(a);
      continue;
    }
    if (grupo.length >= limite || usado + mb > memoria) {
      grupos.push(grupo);
      grupo = [];
      usado = 0;
    }
    grupo.push(a);
    usado += mb;
  }
  if (grupo.length) grupos.push(grupo);
  return { grupos, semVaga };
}

export const cabemMais = (ajustes, livreMb, abertos, ligando = 0) =>
  Math.max(
    0,
    Math.min(
      ajustes.maximoAbertos - abertos,
      Math.floor(
        (livreMb - ligando * ajustes.custoPorAndroidMb - ajustes.ramReservadaMb) / ajustes.custoPorAndroidMb,
      ),
    ),
  );

export function validarDedo(e) {
  if (
    !["inicio", "mover", "fim"].includes(e.fase) ||
    typeof e.id !== "string" ||
    !/^[a-z0-9-]{1,48}$/.test(e.id) ||
    !inteiro(e.x, 0, 4000) ||
    !inteiro(e.y, 0, 4000)
  )
    recusar("Gesto inválido.");
}

const coord = (v) => (inteiro(v, 0, 4000) ? String(v) : recusar("Coordenada inválida."));
const TECLAS = {
  voltar: 4,
  inicio: 3,
  recentes: 187,
  apagar: 67,
  enter: 66,
  tab: 61,
  cima: 19,
  baixo: 20,
  esquerda: 21,
  direita: 22,
};

// Tudo após "shell" passa pelo shell do Android; o texto vai entre aspas simples.
export function comandoEntrada(e) {
  if (e?.tipo === "toque") return ["shell", "input", "tap", coord(e.x), coord(e.y)];
  if (e?.tipo === "segurar")
    return ["shell", "input", "swipe", coord(e.x), coord(e.y), coord(e.x), coord(e.y), "800"];
  if (e?.tipo === "arraste")
    return ["shell", "input", "swipe", coord(e.x), coord(e.y), coord(e.x2), coord(e.y2), "250"];
  if (e?.tipo === "tecla" && typeof e.tecla === "string" && Object.hasOwn(TECLAS, e.tecla))
    return ["shell", "input", "keyevent", String(TECLAS[e.tecla])];
  if (e?.tipo === "texto") {
    if (typeof e.texto !== "string" || !/^[\x20-\x7e]{1,200}$/.test(e.texto))
      recusar("Digite até 200 caracteres, sem acentos.");
    if (e.texto.includes("%s")) recusar("A sequência %s não pode ser digitada.");
    return ["shell", "input", "text", "'" + e.texto.replaceAll(" ", "%s").replaceAll("'", "'\\''") + "'"];
  }
  return recusar("Comando desconhecido.");
}
