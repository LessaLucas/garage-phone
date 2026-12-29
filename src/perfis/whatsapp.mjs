import { recusar, texto, DIA, LIMITE_DIAS } from "../base.mjs";
// Perfil proposto pelo GaragePhone. A disponibilidade depende dos apps e de cada conta.
export const APPS = {
  whatsapp: { pacote: "com.whatsapp", titulo: "WhatsApp", maximo: 2 },
  business: { pacote: "com.whatsapp.w4b", titulo: "WhatsApp Business", maximo: 1 },
};
// Só a criação recebe o padrão. Fichas antigas e escolhas explícitas são preservadas.
export function fichasPadrao() {
  return Object.entries(APPS).flatMap(([app, { maximo }]) =>
    Array.from({ length: maximo }, () => ({ app, rotulo: "", telefone: "", instancia: "" })),
  );
}

export function normalizarTelefone(v) {
  const entrada = String(v ?? "").trim();
  if (entrada && !/^\+?[0-9 ()-]+$/.test(entrada)) recusar("Confira o telefone.");
  const d = entrada.replace(/\D/g, "");
  if (entrada.startsWith("+") && /^\d{8,15}$/.test(d)) return d;
  if (entrada && !d) recusar("Confira o telefone.");
  if (d && !/^\d{10,15}$/.test(d)) recusar("Telefone: informe DDD e número.");
  // Sem DDI, 10 ou 11 dígitos são um número brasileiro.
  return d && d.length <= 11 ? "55" + d : d;
}

// Recebe a lista vinda da tela e preserva as datas que só o servidor conhece.
export function validarWhats(lista, anteriores = [], novoId = () => crypto.randomUUID()) {
  if (!Array.isArray(lista) || !lista.length) recusar("Deixe ao menos um WhatsApp neste Android.");
  if (lista.length > 3) recusar("Use no máximo três fichas por aparelho.");
  const conta = {},
    usados = new Set();
  return lista.map((w) => {
    if (typeof w?.app !== "string" || !Object.hasOwn(APPS, w.app)) recusar("Tipo de WhatsApp desconhecido.");
    const app = APPS[w.app];
    conta[w.app] = (conta[w.app] ?? 0) + 1;
    if (conta[w.app] > app.maximo)
      recusar(`${app.titulo} aceita até ${app.maximo} ${app.maximo > 1 ? "contas" : "conta"} por Android.`);
    const antes = anteriores.find((x) => x.id === w.id && !usados.has(x.id));
    if (antes) usados.add(antes.id);
    const telefone = normalizarTelefone(w.telefone);
    const mesmo = antes && antes.app === w.app && antes.telefone === telefone;
    return {
      id: antes?.id ?? novoId(),
      app: w.app,
      rotulo: texto(w.rotulo, 40, "Apelido"),
      telefone,
      instancia: texto(w.instancia, 60, "Instância"),
      conferidoEm: mesmo ? (antes.conferidoEm ?? null) : null,
    };
  });
}

export function telefoneRepetido(androids, whats, menos) {
  const usados = androids
    .filter((a) => a.id !== menos)
    .flatMap((a) => a.whats)
    .map((w) => w.telefone);
  const todos = [...usados, ...whats.map((w) => w.telefone)].filter(Boolean);
  return todos.find((t, i) => todos.indexOf(t) !== i) ?? null;
}

// Com duas contas no mesmo app, abrir o app não prova qual delas foi usada.
// Nesse caso só a conferência manual de cada número vale para o prazo.
export function prazo(android, zap, ajustes, agora) {
  const divide = android.whats.filter((w) => w.app === zap.app).length > 1;
  const abertura = divide ? null : android.apps?.[APPS[zap.app].pacote]?.abertoEm;
  const base = [abertura, zap.conferidoEm].filter(Boolean).sort().at(-1) ?? null;
  if (!base)
    return {
      base,
      divide: divide && android.apps?.[APPS[zap.app].pacote]?.situacao === "aberto",
      restam: null,
      nivel: "sem",
    };
  const dias = (agora - Date.parse(base)) / DIA;
  return {
    base,
    divide,
    restam: Math.max(0, LIMITE_DIAS - dias),
    nivel: dias >= LIMITE_DIAS ? "vencido" : dias >= ajustes.alertaDias ? "reserva" : "ok",
  };
}

const aberturas = (a) =>
  [...new Set(a.whats.map((w) => APPS[w.app].pacote))]
    .map((p) => a.apps?.[p]?.abertoEm)
    .filter(Boolean)
    .sort();

export function proximaAbertura(android, ajustes) {
  const mais = aberturas(android)[0];
  return mais ? new Date(Date.parse(mais) + ajustes.rodizio.intervaloDias * DIA).toISOString() : null;
}

// Sem conta cadastrada não entra sozinho; tentativa que falhou só repete depois de 12 horas.
export const vencidos = (androids, ajustes, agora) =>
  androids.filter((a) => {
    const quando = proximaAbertura(a, ajustes);
    return quando && Date.parse(quando) <= agora && agora - Date.parse(a.tentativaEm ?? 0) >= DIA / 2;
  });

// Só a lista de conversas ou uma conversa provam que há conta ativa. A tela de carregamento (.Main)
// aparece mesmo quando o app trava, e contar como aberto criaria um prazo falso.
// Telas de termos e de cadastro indicam que não há conta: número novo, desconectado ou bloqueado.
export function situacaoDoApp(telas, pacote) {
  const linha = telas.split("\n").find((l) => /ResumedActivity/.test(l) && l.includes(pacote + "/"));
  const tela = linha?.split(pacote + "/")[1].split(/[\s}]/)[0] ?? "";
  if (!tela || /^(com\.whatsapp(\.w4b)?)?\.Main$/.test(tela)) return "não confirmou";
  if (/eula|regist|verify/i.test(tela)) return "sem conta";
  return /HomeActivity|\.Conversation/.test(tela) ? "aberto" : "confira a tela";
}
