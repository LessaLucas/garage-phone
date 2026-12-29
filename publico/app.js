import { transmitir } from "./transmissao.js";
// GaragePhone: painel dos Androids. Sem bibliotecas e sem etapa de build.
const $ = (s, e = document) => e.querySelector(s);
const SVG = new Set(["svg", "path", "line", "text"]);
function h(tag, props, ...filhos) {
  const el = SVG.has(tag)
    ? document.createElementNS("http://www.w3.org/2000/svg", tag)
    : document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v == null || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "value" || k === "checked") el[k] = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  el.append(...filhos.flat(9).filter((f) => f != null && f !== false));
  return el;
}
const virgula = (n, c = 1) => n.toFixed(c).replace(".", ",");
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
const data = (d) =>
  new Date(d).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
function telefone(t) {
  if (!t) return "sem número";
  const d = t.startsWith("55") && t.length >= 12 ? t.slice(2) : t;
  return d === t
    ? "+" + t
    : d.length === 11
      ? `${d.slice(0, 2)} ${d.slice(2, 7)}-${d.slice(7)}`
      : d.length === 10
        ? `${d.slice(0, 2)} ${d.slice(2, 6)}-${d.slice(6)}`
        : "+" + t;
}

// ---- servidor --------------------------------------------------------------
let P = null,
  tela = null,
  rapidoAte = 0;
let bloqueado = false,
  geracao = 0,
  consulta = 0;
function entrar() {
  if (bloqueado) return;
  geracao++;
  bloqueado = true;
  P = null;
  tela = null;
  rotaAtual = null;
  document.querySelectorAll("dialog").forEach((d) => d.close());
  for (const id of ["conteudo", "instrumentos", "comandos", "abas", "rodada", "avisos"]) {
    const el = $("#" + id);
    el.replaceChildren();
    chaves.delete(el);
  }
  $("#painel").hidden = true;
  $("#acesso").hidden = false;
  $("#senha").value = "";
  $("#senha").focus();
}
async function api(metodo, caminho, corpo) {
  const arquivo = corpo instanceof File;
  const r = await fetch("/api/" + caminho, {
    method: metodo,
    headers: {
      "x-garage-phone": "1",
      ...(arquivo ? { "content-type": "application/vnd.android.package-archive" } : {}),
    },
    body: arquivo ? corpo : corpo && JSON.stringify(corpo),
    signal: AbortSignal.timeout(arquivo ? 660000 : 30000),
  });
  if (r.status === 401 && caminho !== "entrar") entrar();
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).erro ?? "O servidor não respondeu.");
  return r;
}
$("#login").addEventListener("submit", async (e) => {
  e.preventDefault();
  const botao = $("#login button");
  botao.disabled = true;
  $("#erro-login").textContent = "";
  try {
    await api("POST", "entrar", { senha: $("#senha").value });
    $("#senha").value = "";
    geracao++;
    bloqueado = false;
    $("#acesso").hidden = true;
    $("#painel").hidden = false;
    await buscar();
  } catch (e) {
    $("#erro-login").textContent = e.message;
    $("#senha").select();
  } finally {
    botao.disabled = false;
  }
});
$("#sair").addEventListener("click", async () => {
  try {
    await api("POST", "sair");
    entrar();
  } catch {
    avisar("Não foi possível encerrar a sessão. Confira a conexão.", true);
  }
});
function avisar(texto, erro = false) {
  const p = h("p", { class: erro ? "erro" : "" }, texto);
  $("#avisos").append(p);
  setTimeout(() => p.remove(), erro ? 8000 : 4000);
}
async function mandar(caminho, corpo, sucesso, metodo = "POST") {
  try {
    const r = await (await api(metodo, caminho, corpo)).json();
    if (sucesso) avisar(sucesso);
    rapidoAte = Date.now() + 5000;
    await buscar();
    return r;
  } catch (e) {
    avisar(e.message, true);
    return null;
  }
}
const ordem = (a, acao, corpo, ok) => mandar(`androids/${a.id}/${acao}`, corpo, ok);
let semRede = false;
async function buscar() {
  if (bloqueado) return;
  const inicio = geracao,
    ordem = ++consulta;
  try {
    const painel = await (await api("GET", "painel")).json();
    if (geracao !== inicio || ordem !== consulta) return;
    if (painel.falhaHistorico && !P?.falhaHistorico)
      avisar("Falha ao gravar o histórico. Confira o disco no servidor.", true);
    P = painel;
    semRede = false;
    $("#sair").hidden = P.demonstracao;
    $("#demo").hidden = !P.demonstracao;
  } catch {
    if (geracao !== inicio || ordem !== consulta) return;
    semRede = true;
  }
  desenhar();
}
(async () => {
  for (;;) {
    if (!P || !document.hidden) await buscar();
    const ativo = P?.rodada?.ativa || P?.androids.some((a) => a.tarefa?.ativa) || Date.now() < rapidoAte;
    await new Promise((r) => setTimeout(r, ativo ? 1200 : 3000));
  }
})();

// Só troca o conteúdo quando algo mudou, e devolve o foco ao mesmo controle.
const chaves = new WeakMap();
function trocar(el, chave, criar) {
  const k = JSON.stringify(chave);
  if (chaves.get(el) === k) return;
  chaves.set(el, k);
  const foco = el.contains(document.activeElement) ? document.activeElement.dataset.f : null;
  el.replaceChildren(...[criar()].flat(9).filter(Boolean));
  if (foco) el.querySelector(`[data-f="${CSS.escape(foco)}"]`)?.focus({ preventScroll: true });
}
const botao = (texto, onclick, { classe, off, dica } = {}) =>
  h("button", { type: "button", class: classe, disabled: off, title: dica, onclick, "data-f": texto }, texto);

// ---- peças -----------------------------------------------------------------
const placa = (w) =>
  h(
    "div",
    { class: `placa ${w.app} ${w.telefone ? "" : "semnum"}` },
    h("span", null, h("i", null, w.app === "business" ? "Business" : "WhatsApp"), h("i", null, w.rotulo)),
    h("b", null, telefone(w.telefone)),
  );

const PRAZO = {
  sem: (p) => [
    p.divide ? "Confira a conta" : "Sem conta ainda",
    p.divide ? "Duas contas no mesmo app: abra cada uma e confirme aqui." : "Abra o app e confira a conta.",
  ],
  ok: (p) => [`${plural(Math.floor(p.restam), "dia", "dias")} de folga`, `Última conferência em ${data(p.base)}`],
  reserva: (p) => [
    p.restam < 1 ? "Menos de 1 dia" : `${plural(Math.floor(p.restam), "dia", "dias")} e acaba`,
    "Confira a conexão desta conta.",
  ],
  vencido: () => ["Prazo vencido", "Confira a conta e os aparelhos conectados."],
};
function tanque(p) {
  const [titulo, texto] = PRAZO[p.nivel](p),
    graus = p.restam == null ? -78 : -78 + (p.restam / P.opcoes.limiteDias) * 156;
  return h(
    "div",
    { class: "tanque" },
    h(
      "svg",
      { viewBox: "0 0 100 58", "aria-hidden": "true" },
      h("path", { class: "arco", d: "M10 50A40 40 0 0 1 90 50" }),
      h("path", { class: "arco baixo", d: "M10 50A40 40 0 0 1 21.7 21.7" }),
      h("line", { class: "agulha", x1: 50, y1: 50, x2: 50, y2: 18, style: `rotate:${graus}deg` }),
      h("text", { x: 18, y: 57 }, "V"),
      h("text", { x: 74, y: 57 }, "C"),
    ),
    h("div", null, h("b", { class: "t-" + p.nivel }, titulo), h("span", null, texto)),
  );
}
const GRAVIDADE = ["vencido", "reserva", "sem", "ok"];
const cadastrados = (a) => a.whats.filter((w) => w.telefone);
const pior = (a) =>
  (cadastrados(a).length ? cadastrados(a) : a.whats)
    .map((w) => w.prazo)
    .sort(
      (x, y) => GRAVIDADE.indexOf(x.nivel) - GRAVIDADE.indexOf(y.nivel) || (x.restam ?? 0) - (y.restam ?? 0),
    )[0];
const ESTADO = { ligado: "Ligado", ligando: "Ligando", desligando: "Desligando", desligado: "Desligado" };
const estado = (a) =>
  h(
    "span",
    { class: "estado " + a.situacao },
    a.situacao === "ligado" && a.repouso ? "Ligado, tela em repouso" : ESTADO[a.situacao],
  );
function andamento(a) {
  const t = a.tarefa;
  if (!t) return null;
  if (t.ativa)
    return h(
      "div",
      { class: "andamento" },
      h("b", null, t.titulo),
      h(
        "ol",
        null,
        t.etapas.map((e, i) => h("li", { class: i < t.etapa ? "feito" : i === t.etapa ? "agora" : "" }, e)),
      ),
    );
  return t.erro
    ? h("p", { class: "recado erro" }, t.erro)
    : t.aviso
      ? h("p", { class: "recado" }, t.aviso.replaceAll("sem conta", "falta cadastrar o número"))
      : null;
}

// Aparelho com imagem ao vivo. O elemento é mantido na página para a porta animar.
function criarFone(id, { rapido = false } = {}) {
  const img = h("img", { alt: "", draggable: "false" }),
    aviso = h("em", null, "Desligado");
  const vidro = h("span", { class: "vidro" }, img, h("span", { class: "porta" }, aviso)),
    el = h("div", { class: "fone" }, vidro);
  let situacao = null,
    marca = "",
    url = null,
    direto = false,
    fluxo,
    tentarEm = 0;
  let pendente,
    desenhando = false;
  const visivel = () => {
    const r = el.getBoundingClientRect();
    return el.isConnected && situacao === "ligado" && r.bottom > 0 && r.top < innerHeight && !document.hidden;
  };
  async function mostrar(blob) {
    pendente = blob;
    if (desenhando) return;
    desenhando = true;
    while (pendente && el.isConnected) {
      const nova = URL.createObjectURL(pendente);
      pendente = null;
      const proxima = new Image();
      proxima.src = nova;
      try {
        await proxima.decode();
        if (!el.isConnected) {
          URL.revokeObjectURL(nova);
          break;
        }
        img.src = nova;
        if (url) URL.revokeObjectURL(url);
        url = nova;
      } catch {
        URL.revokeObjectURL(nova);
      }
    }
    desenhando = false;
  }
  function iniciar() {
    const sessao = new AbortController();
    fluxo = sessao;
    const vigiar = setInterval(() => {
      if (!visivel()) sessao.abort();
    }, 250);
    return transmitir(id, sessao.signal, (blob) => {
      if (!sessao.signal.aborted) {
        direto = true;
        marca = "";
        mostrar(blob);
      }
    })
      .catch(() => {})
      .finally(() => {
        clearInterval(vigiar);
        if (!sessao.signal.aborted) tentarEm = Date.now() + 10000;
        direto = false;
        fluxo = null;
      });
  }
  (async () => {
    await new Promise((r) => setTimeout(r, 20));
    while (el.isConnected) {
      if (visivel() && rapido && Date.now() >= tentarEm) {
        await iniciar();
        continue;
      }
      if (visivel())
        try {
          const resp = await fetch(`/api/androids/${id}/tela?marca=${marca}${rapido ? "" : "&miniatura"}`, {
            headers: { "x-garage-phone": "1" },
          });
          if (resp.status === 200) {
            await mostrar(await resp.blob());
            marca = resp.headers.get("x-marca") ?? "";
          } else if (!resp.ok) await new Promise((r) => setTimeout(r, 1500));
        } catch {
          await new Promise((r) => setTimeout(r, 2000));
        }
      await new Promise((r) => setTimeout(r, rapido ? 100 : 3500));
    }
    if (url) URL.revokeObjectURL(url);
  })();
  return {
    el,
    img,
    vidro,
    get direto() {
      return direto;
    },
    atualizar(a) {
      situacao = a.situacao;
      if (situacao !== "ligado") fluxo?.abort();
      el.className = `fone ${a.cor} ${a.situacao}`;
      aviso.textContent = ESTADO[a.situacao];
    },
  };
}

const ligarDesligar = (a) =>
  a.situacao === "desligado"
    ? botao("Ligar", () => ordem(a, "ligar"), {
        classe: "p",
        off: a.tarefa?.ativa || !P.cabemMais,
        dica: P.cabemMais ? null : "Não há vaga ou memória para outro Android agora",
      })
    : botao("Desligar", () => ordem(a, "desligar"), { off: a.tarefa?.ativa || a.situacao !== "ligado" });

// ---- páginas ---------------------------------------------------------------
function aplicativo(a, pacote, ocupado) {
  const [tipo, app] = Object.entries(P.opcoes.apps).find(([, v]) => v.pacote === pacote);
  const business = tipo === "business",
    guardado = P.instaladores[pacote],
    versao = a.apps?.[pacote]?.versao;
  const duas = a.whats.filter((w) => w.app === tipo).length > 1;
  const ajuda = business
    ? "Use outro número. Se o Business sugerir transferir a conta atual, escolha usar um número diferente."
    : duas &&
      "Para o segundo chip, abra Configurações no WhatsApp, toque na seta ao lado do seu nome e escolha Adicionar conta. Confira cada número separadamente.";
  const status = versao
    ? "Versão " + versao
    : guardado
      ? "O instalador está pronto para a próxima partida."
      : business
        ? "Instale pela Play Store e depois guarde o instalador para os próximos Androids."
        : "Use a Play Store ou baixe o instalador em Ajustes.";
  return h(
    "div",
    { class: "item" },
    h(
      "div",
      null,
      h("h3", null, app.titulo),
      h("p", null, status),
      ajuda && h("p", { style: "margin-top:6px" }, ajuda),
    ),
    h(
      "div",
      { class: "linha" },
      versao &&
        botao(business ? "Abrir Business" : "Abrir WhatsApp", () => ordem(a, "abrir", { app: tipo }), {
          off: ocupado,
        }),
      business &&
        !versao &&
        guardado &&
        botao("Instalar Business", () => ordem(a, "instalar-business"), { off: ocupado }),
      !versao && !guardado && botao("Abrir Play Store", () => ordem(a, "play", { app: tipo }), { off: ocupado }),
      (versao || !guardado) &&
        botao(
          guardado ? "Guardar esta versão" : "Guardar instalador",
          () => ordem(a, "guardar-app", { app: tipo }),
          { off: ocupado },
        ),
    ),
  );
}

function fichaAndroid() {
  return h(
    "div",
    { class: "placa padrao" },
    h("span", null, "Android 15", h("i", null, "API 35")),
    h("b", null, "Padrão"),
  );
}
const memoria = (a) =>
  virgula(a.recursos.ramMb / 1024, Number.isInteger(a.recursos.ramMb / 1024) ? 0 : 1) + " GB de RAM";
function instalarApk(a) {
  janela("estreito", (d) => {
    const arquivo = h("input", { type: "file", accept: ".apk", required: true }),
      enviar = h("button", { class: "p" }, "Instalar APK"),
      cancelar = botao("Cancelar", () => d.close(), { classe: "nu" }),
      erro = h("p", { role: "alert" });
    d.append(
      h(
        "form",
        {
          onsubmit: async (e) => {
            e.preventDefault();
            const f = arquivo.files[0];
            if (!f || !/\.apk$/i.test(f.name) || f.size > 320 * 1024 * 1024 || !f.size) {
              erro.textContent = "Escolha um APK de até 320 MB.";
              return;
            }
            enviar.disabled = arquivo.disabled = cancelar.disabled = true;
            enviar.textContent = "Instalando…";
            erro.textContent = "";
            try {
              await api("POST", "androids/" + a.id + "/apk", f);
              d.close();
              avisar(P.demonstracao ? "Instalação simulada." : "APK instalado em " + a.nome + ".");
              await buscar();
            } catch (e) {
              erro.textContent = e.message;
            } finally {
              enviar.disabled = arquivo.disabled = cancelar.disabled = false;
              enviar.textContent = "Instalar APK";
            }
          },
        },
        h("h1", null, "Instalar em " + a.nome),
        h(
          "p",
          null,
          "Use um APK único de uma fonte confiável. Se o aplicativo já existir, o Android tentará atualizá-lo.",
        ),
        campoDe("Arquivo APK", arquivo, "Até 320 MB. A cópia temporária é removida após a tentativa."),
        h("div", { class: "rodape" }, erro, cancelar, enviar),
      ),
    );
  });
}

const paginas = {
  garagem() {
    const cab = h("div", { class: "cab" }),
      grade = h("div", { class: "vagas" }),
      cartoes = new Map();
    const nova = h("button", {
      type: "button",
      class: "vaga vazia",
      "data-f": "novo",
      onclick: () => formulario(),
    });
    const busca = h("input", {
      type: "search",
      placeholder: "Nome ou número",
      "aria-label": "Buscar Android",
      autocomplete: "off",
    });
    const filtro = h(
      "select",
      { "aria-label": "Filtrar aparelhos" },
      [
        ["", "Todos"],
        ["ligado", "Ligados"],
        ["desligado", "Desligados"],
        ["android", "Android padrão"],
        ["whatsapp", "WhatsApp"],
      ].map(([v, n]) => h("option", { value: v }, n)),
    );
    const titulo = h("div"),
      ferramentas = h(
        "div",
        { class: "filtros" },
        busca,
        filtro,
        botao("Novo Android", () => formulario(), { classe: "p" }),
      );
    const vazio = h("p", { class: "sem-resultados", hidden: true }, "Nenhum aparelho encontrado.");
    cab.append(titulo, ferramentas);
    const normal = (v) =>
      v
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "");
    function filtrar() {
      if (!P) return;
      const termo = normal(busca.value.trim()),
        digitos = termo.replace(/\D/g, "");
      let n = 0;
      for (const a of P.androids) {
        const el = cartoes.get(a.id)?.el;
        if (!el) continue;
        const existe =
          normal([a.nome, a.id, ...a.whats.flatMap((w) => [w.rotulo, w.instancia])].join(" ")).includes(termo) ||
          Boolean(digitos && a.whats.some((w) => w.telefone.includes(digitos)));
        el.hidden = !existe || !!(filtro.value && ![a.perfil, a.situacao].includes(filtro.value));
        if (!el.hidden) n++;
      }
      vazio.hidden = !!n || !P.androids.length;
      nova.hidden = !!(termo || filtro.value);
    }
    busca.addEventListener("input", filtrar);
    filtro.addEventListener("change", filtrar);
    return {
      el: h("div", null, cab, vazio, grade),
      atualizar() {
        const zaps = P.androids.flatMap(cadastrados).length,
          faltam = P.ajustes.meta - zaps;
        ferramentas.hidden = !P.androids.length;
        trocar(titulo, [P.androids.length, zaps], () => [
          h("h1", null, P.androids.length ? "Vagas" : "Sua primeira vaga"),
          h(
            "p",
            null,
            P.androids.length
              ? plural(P.androids.length, "Android", "Androids") +
                  " · " +
                  plural(zaps, "número cadastrado", "números cadastrados")
              : "Escolha um Android padrão ou prepare os dois aplicativos de WhatsApp.",
          ),
        ]);
        for (const [id, c] of cartoes)
          if (!P.androids.some((a) => a.id === id)) {
            c.el.remove();
            cartoes.delete(id);
          }
        P.androids.forEach((a, i) => {
          let c = cartoes.get(a.id);
          if (!c) {
            const fone = criarFone(a.id),
              info = h("div", { class: "info" }),
              link = h("a", { href: "#/android/" + a.id, "aria-label": "Abrir " + a.nome }, fone.el);
            c = {
              fone,
              info,
              el: h("article", { class: "vaga" }, link, info, h("div", { class: "linha acoes" })),
            };
            cartoes.set(a.id, c);
          }
          if (grade.children[i] !== c.el) grade.insertBefore(c.el, grade.children[i] ?? null);
          c.fone.atualizar(a);
          c.el.firstChild.setAttribute("aria-label", "Abrir " + a.nome);
          const p = pior(a);
          trocar(
            c.info,
            [a.nome, a.situacao, a.repouso, a.tarefa, a.whats, a.recursos, a.vaga, P.cabemMais > 0],
            () => [
              h(
                "div",
                { class: "nome" },
                h(
                  "div",
                  null,
                  h("h2", null, h("a", { href: "#/android/" + a.id, "data-f": "nome" }, a.nome)),
                  estado(a),
                ),
                h("span", { class: "numvaga", "aria-label": "Vaga " + a.vaga }, String(a.vaga).padStart(2, "0")),
              ),
              h("div", { class: "placas" }, a.whats.length ? a.whats.map(placa) : fichaAndroid()),
              andamento(a) ??
                (p
                  ? tanque(p)
                  : h(
                      "p",
                      { class: "suave recursos" },
                      memoria(a),
                      h("br"),
                      plural(a.recursos.nucleos, "núcleo", "núcleos"),
                    )),
            ],
          );
          trocar(c.el.lastChild, [a.situacao, a.perfil, a.tarefa?.ativa, P.cabemMais > 0], () => [
            ligarDesligar(a),
            a.perfil === "whatsapp" &&
              a.situacao === "ligado" &&
              botao("Abrir WhatsApps", () => ordem(a, "abrir"), { off: a.tarefa?.ativa }),
            h("a", { class: "botao", href: "#/android/" + a.id, "data-f": "gerir" }, "Gerenciar"),
          ]);
        });
        if (grade.lastChild !== nova) grade.append(nova);
        trocar(nova, [faltam], () =>
          h(
            "span",
            null,
            h(
              "span",
              { class: "mais" },
              h(
                "svg",
                { viewBox: "0 0 24 24", width: 34, "aria-hidden": "true" },
                h("path", { d: "M12 4v16M4 12h16", stroke: "currentColor", "stroke-width": 3 }),
              ),
            ),
            h("b", null, "Novo Android"),
            h("span", { class: "suave" }, "Android padrão ou até 3 WhatsApps"),
          ),
        );
        filtrar();
      },
    };
  },

  android(id) {
    const fone = criarFone(id, { rapido: true }),
      cab = h("div", { class: "cab" }),
      lado = h("div"),
      controles = h("div");
    const { vidro, img } = fone;
    vidro.tabIndex = 0;
    vidro.setAttribute("role", "application");
    vidro.setAttribute("aria-label", "Tela do Android. Clique e digite.");
    // Uma entrada por vez, para toques e letras chegarem na ordem.
    let fila = Promise.resolve(),
      buffer = "",
      espera,
      inicio = null,
      rolagem = 0;
    const ligado = () => P?.androids.find((a) => a.id === id)?.situacao === "ligado";
    const enviar = (e) => {
      if (ligado())
        fila = fila
          .then(async () => {
            const r = await api("POST", `androids/${id}/entrada`, e);
            await r.json();
          })
          .catch((x) => avisar(x.message, true));
      return fila;
    };
    const soltar = () => {
      clearTimeout(espera);
      if (buffer) enviar({ tipo: "texto", texto: buffer });
      buffer = "";
    };
    // Preservar as coordenadas inclusive na transição entre os dois modos.
    const reduzida = () => img.naturalWidth === 450 && img.naturalHeight === 800;
    const ponto = (e) => {
      const r = img.getBoundingClientRect();
      return [
        [e.clientX - r.left, r.width, reduzida() ? 720 : img.naturalWidth],
        [e.clientY - r.top, r.height, reduzida() ? 1280 : img.naturalHeight],
      ].map(([v, tamanho, pixels]) => Math.max(0, Math.min(pixels - 1, Math.round((v / tamanho) * pixels))));
    };
    const dedo = (g, fase, [x, y]) => enviar({ tipo: "dedo", id: g.id, fase, x, y });
    vidro.addEventListener("pointerdown", (e) => {
      if (inicio || e.button !== 0 || !img.naturalWidth || !ligado()) return;
      soltar();
      vidro.focus({ preventScroll: true });
      const p = ponto(e);
      inicio = {
        p,
        ultimo: p,
        t: Date.now(),
        pointer: e.pointerId,
        direto: fone.direto,
        id: Date.now().toString(36) + "-" + Math.random().toString(36).slice(2),
      };
      vidro.setPointerCapture(e.pointerId);
      if (inicio.direto) dedo(inicio, "inicio", p);
      const r = vidro.getBoundingClientRect(),
        t = h("i", { class: "toque", style: `left:${e.clientX - r.left}px;top:${e.clientY - r.top}px` });
      vidro.append(t);
      setTimeout(() => t.remove(), 500);
    });
    // Enquanto um movimento viaja pela rede, guardar só a posição mais recente.
    vidro.addEventListener("pointermove", (e) => {
      const g = inicio;
      if (!g?.direto || e.pointerId !== g.pointer || !ligado()) return;
      g.ultimo = ponto(e);
      if (g.movendo) return;
      g.movendo = true;
      const mover = async () => {
        while (inicio === g && ligado()) {
          const p = g.ultimo;
          await dedo(g, "mover", p);
          if (p === g.ultimo) break;
        }
        g.movendo = false;
      };
      requestAnimationFrame(mover);
    });
    function terminar(e) {
      const g = inicio;
      if (!g || (e?.pointerId != null && e.pointerId !== g.pointer)) return;
      inicio = null;
      const fim = e?.type === "pointerup" ? ponto(e) : g.ultimo;
      if (g.direto) {
        dedo(g, "fim", fim);
        return;
      }
      if (e?.type !== "pointerup") return;
      const [x, y] = g.p,
        [x2, y2] = fim;
      enviar(
        Math.hypot(x2 - x, y2 - y) > 15
          ? { tipo: "arraste", x, y, x2, y2 }
          : { tipo: Date.now() - g.t > 600 ? "segurar" : "toque", x, y },
      );
    }
    for (const tipo of ["pointerup", "pointercancel", "lostpointercapture", "blur"])
      vidro.addEventListener(tipo, terminar);
    vidro.addEventListener("contextmenu", (e) => e.preventDefault());
    vidro.addEventListener(
      "wheel",
      (e) => {
        if (!ligado() || !img.naturalWidth || !e.deltaY || inicio) return;
        e.preventDefault();
        if (Date.now() - rolagem < (fone.direto ? 200 : 350)) return;
        rolagem = Date.now();
        const [x, y] = ponto(e),
          d = -Math.sign(e.deltaY) * Math.min(420, Math.max(120, Math.abs(e.deltaY) * 3));
        enviar({
          tipo: "arraste",
          x,
          y,
          x2: x,
          y2: Math.max(20, Math.min((reduzida() ? 1280 : img.naturalHeight) - 20, Math.round(y + d))),
        });
      },
      { passive: false },
    );
    vidro.addEventListener("keydown", (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.key === "Tab" || e.isComposing) return;
      const tecla = {
        Backspace: "apagar",
        Enter: "enter",
        Escape: "voltar",
        ArrowUp: "cima",
        ArrowDown: "baixo",
        ArrowLeft: "esquerda",
        ArrowRight: "direita",
      }[e.key];
      if (tecla) {
        soltar();
        enviar({ tipo: "tecla", tecla });
      } else if (/^[\x20-\x7e]$/.test(e.key)) {
        buffer += e.key;
        clearTimeout(espera);
        espera = setTimeout(soltar, fone.direto ? 35 : 180);
      } else return;
      e.preventDefault();
    });
    vidro.addEventListener("paste", (e) => {
      const t = e.clipboardData.getData("text").trim();
      if (t) {
        e.preventDefault();
        soltar();
        enviar({ tipo: "texto", texto: t });
      }
    });
    const campo = h("input", {
      "aria-label": "Texto para o Android",
      placeholder: "Digitar no Android",
      maxlength: 200,
      autocomplete: "off",
      autocapitalize: "off",
      autocorrect: "off",
      spellcheck: "false",
    });
    controles.append(
      h(
        "div",
        { class: "teclas" },
        [
          ["Voltar", "voltar"],
          ["Início", "inicio"],
          ["Recentes", "recentes"],
          ["Apagar", "apagar"],
          ["Tab", "tab"],
          ["Enter", "enter"],
        ].map(([t, tecla]) =>
          botao(t, () => {
            soltar();
            enviar({ tipo: "tecla", tecla });
            vidro.focus({ preventScroll: true });
          }),
        ),
      ),
      h(
        "form",
        {
          class: "digitar",
          onsubmit: (e) => {
            e.preventDefault();
            if (campo.value) enviar({ tipo: "texto", texto: campo.value });
            campo.value = "";
          },
        },
        campo,
        h("button", null, "Enviar"),
      ),
    );
    const dica = h("p");
    return {
      el: h(
        "div",
        null,
        cab,
        h("div", { class: "detalhe" }, h("div", { class: "palco" }, fone.el, controles, dica), lado),
      ),
      atualizar() {
        const a = P.androids.find((x) => x.id === id);
        if (!a) {
          location.hash = "#/";
          return;
        }
        fone.atualizar(a);
        controles.hidden = a.situacao !== "ligado";
        vidro.tabIndex = a.situacao === "ligado" ? 0 : -1;
        dica.textContent =
          a.situacao === "ligado"
            ? "Clique na tela para tocar, segure para pressionar, arraste ou role para navegar. O teclado escreve direto, sem acentos."
            : a.situacao === "desligado"
              ? "Ligue o Android para ver e usar a tela."
              : "Isso leva cerca de um minuto.";
        trocar(cab, [a.nome, a.perfil, a.situacao, a.repouso, a.tarefa?.ativa, P.cabemMais > 0], () => [
          h("div", null, h("h1", null, a.nome), h("p", null, estado(a))),
          h(
            "div",
            { class: "linha" },
            h("a", { class: "botao", href: "#/", "data-f": "volta" }, "Todas as vagas"),
            botao("Editar", () => formulario(P.androids.find((x) => x.id === id))),
            a.perfil === "whatsapp" &&
              a.situacao === "ligado" &&
              botao("Abrir WhatsApps", () => ordem(a, "abrir"), { off: a.tarefa?.ativa }),
            ligarDesligar(a),
          ),
        ]);
        const hist = P.historico.filter((x) => x.android === id).slice(0, 8),
          pacotes = [...new Set(a.whats.map((w) => w.pacote))],
          ocupado = a.tarefa?.ativa || a.situacao !== "ligado";
        trocar(lado, [a, hist, P.instaladores, P.androids.length], () => [
          andamento(a) && h("div", { class: "bloco" }, andamento(a)),
          a.perfil === "whatsapp" &&
            h(
              "section",
              { class: "bloco" },
              h("h2", null, "WhatsApps"),
              a.whats.map((w) =>
                h(
                  "div",
                  { class: "ficha" },
                  h(
                    "div",
                    null,
                    placa(w),
                    w.instancia &&
                      h(
                        "p",
                        { class: "suave", style: "font-size:13.5px;margin-top:6px" },
                        "Instância: " + w.instancia,
                      ),
                  ),
                  w.telefone ? tanque(w.prazo) : h("span", { class: "suave" }, "Vaga livre"),
                  w.telefone &&
                    botao("Conferi agora", () => ordem(a, "conferir", { zap: w.id }, "Conferência registrada."), {
                      dica: "Use depois de abrir esta conta e ver que está conectada",
                    }),
                ),
              ),
              h(
                "div",
                { class: "linha", style: "margin-top:6px" },
                botao("Adicionar ou alterar números", () => formulario(P.androids.find((x) => x.id === id))),
              ),
            ),
          h(
            "section",
            { class: "bloco" },
            h("h2", null, "Apps"),
            pacotes.map((p) => aplicativo(a, p, ocupado)),
            h(
              "div",
              { class: "linha", style: "margin-top:6px" },
              botao("Instalar APK", () => instalarApk(a), { off: ocupado }),
              botao("Play Store", () => ordem(a, "play"), { off: ocupado }),
              pacotes.length > 0 &&
                botao("Instalar versão guardada", () => ordem(a, "atualizar"), {
                  off: ocupado || !pacotes.some((p) => P.instaladores[p]),
                }),
            ),
          ),
          h(
            "section",
            { class: "bloco" },
            h("h2", null, "Últimos acontecimentos"),
            hist.length
              ? h(
                  "ul",
                  { class: "historia" },
                  hist.map((e) =>
                    h(
                      "li",
                      null,
                      h("time", null, data(e.em).slice(0, 5)),
                      h("time", null, data(e.em).slice(-5)),
                      h("span", { class: e.tipo }, e.texto),
                    ),
                  ),
                )
              : h("p", { class: "suave" }, "Nada por aqui ainda."),
          ),
          h(
            "section",
            { class: "bloco" },
            h("h2", null, "Ficha técnica"),
            h(
              "dl",
              { class: "dados" },
              [
                ["Perfil", a.perfil === "android" ? "Android padrão" : "WhatsApp"],
                ["Memória", memoria(a)],
                ["Núcleos", a.recursos.nucleos],
                ["Código", a.id],
                ["Porta", a.porta],
                ["Espaço em disco", a.tamanhoGb ? virgula(a.tamanhoGb) + " GB" : "medindo"],
                ["Criado em", data(a.criadoEm)],
              ].map(([k, v]) => h("div", null, h("dt", null, k), h("dd", null, String(v)))),
            ),
            h(
              "div",
              { class: "item", style: "margin-top:16px" },
              h("p", null, "Sai da garagem, mas os dados ficam na lixeira."),
              botao("Aposentar Android", () => aposentar(a), {
                classe: "perigo",
                off: a.situacao !== "desligado" || a.tarefa?.ativa,
                dica: a.situacao === "desligado" ? null : "Desligue antes",
              }),
            ),
          ),
        ]);
      },
    };
  },

  numeros() {
    const el = h("div");
    return {
      el,
      atualizar() {
        const linhas = P.androids
          .flatMap((a) => cadastrados(a).map((w) => ({ a, w })))
          .sort(
            (x, y) =>
              GRAVIDADE.indexOf(x.w.prazo.nivel) - GRAVIDADE.indexOf(y.w.prazo.nivel) ||
              (x.w.prazo.restam ?? 0) - (y.w.prazo.restam ?? 0),
          );
        trocar(
          el,
          linhas.map(({ a, w }) => [a.nome, a.situacao, w]),
          () => [
            h(
              "div",
              { class: "cab" },
              h(
                "div",
                null,
                h("h1", null, "Números"),
                h("p", null, "Os que precisam de atenção aparecem primeiro."),
              ),
            ),
            linhas.length
              ? h(
                  "table",
                  null,
                  h(
                    "thead",
                    null,
                    h(
                      "tr",
                      null,
                      ["Placa", "Android", "Instância", "Prazo", ""].map((t) => h("th", { scope: "col" }, t)),
                    ),
                  ),
                  h(
                    "tbody",
                    null,
                    linhas.map(({ a, w }) =>
                      h(
                        "tr",
                        null,
                        h("td", null, placa(w)),
                        h(
                          "td",
                          null,
                          h("a", { href: "#/android/" + a.id, "data-f": "ir" + w.id }, h("b", null, a.nome)),
                          h("br"),
                          estado(a),
                        ),
                        h("td", null, w.instancia || h("span", { class: "suave" }, "Não informada")),
                        h("td", null, tanque(w.prazo)),
                        h(
                          "td",
                          null,
                          botao("Conferi agora", () =>
                            ordem(a, "conferir", { zap: w.id }, "Conferência registrada."),
                          ),
                        ),
                      ),
                    ),
                  ),
                )
              : h("p", null, "Nenhum número ainda. Preencha as fichas do Android em Vagas."),
          ],
        );
      },
    };
  },

  rodizio() {
    const pista = h("section", { class: "bloco" }),
      form = h("section", { class: "bloco" });
    const campos = {
      ativo: h("input", { type: "checkbox" }),
      dias: numero(1, 10),
      inicio: h("input", { type: "time", required: true }),
      fim: h("input", { type: "time", required: true }),
      min: numero(1, 240),
      alerta: numero(1, 13),
    };
    const { rodizio: r, minutosAbertos, alertaDias } = P.ajustes;
    Object.assign(campos.ativo, { checked: r.ativo });
    campos.dias.value = r.intervaloDias;
    campos.inicio.value = r.inicio;
    campos.fim.value = r.fim;
    campos.min.value = minutosAbertos;
    campos.alerta.value = alertaDias;
    form.append(
      h("h2", null, "Regras"),
      h(
        "form",
        {
          onsubmit: (e) => {
            e.preventDefault();
            mandar(
              "ajustes",
              {
                minutosAbertos: +campos.min.value,
                alertaDias: +campos.alerta.value,
                rodizio: {
                  ativo: campos.ativo.checked,
                  intervaloDias: +campos.dias.value,
                  inicio: campos.inicio.value,
                  fim: campos.fim.value,
                },
              },
              "Rodízio salvo.",
              "PATCH",
            );
          },
        },
        h(
          "label",
          { class: "marcar", style: "margin-bottom:18px" },
          campos.ativo,
          h(
            "span",
            null,
            h("b", null, "Rodízio automático"),
            h(
              "small",
              null,
              "Liga os aparelhos pendentes, abre os apps e desliga os que iniciou. Horário de " +
                P.opcoes.fuso +
                ".",
            ),
          ),
        ),
        h(
          "div",
          { class: "campos" },
          campoDe("Repetir a cada (dias)", campos.dias),
          campoDe("Começar às", campos.inicio),
          campoDe("Não iniciar depois das", campos.fim),
          campoDe("Minutos aberto", campos.min),
          campoDe(
            "Avisar após (dias)",
            campos.alerta,
            "O painel usa 14 dias como referência, sem verificar sessões externas.",
          ),
        ),
        h("div", { style: "margin-top:18px" }, h("button", { class: "p" }, "Salvar rodízio")),
      ),
    );
    return {
      el: h(
        "div",
        null,
        h(
          "div",
          { class: "cab" },
          h(
            "div",
            null,
            h("h1", null, "Rodízio"),
            h(
              "p",
              null,
              "A abertura automática é por aplicativo. Com duas contas no mesmo app, abra e confira cada número separadamente.",
            ),
          ),
        ),
        pista,
        form,
      ),
      atualizar() {
        const participantes = P.androids.filter((a) => a.perfil === "whatsapp");
        const agora = Date.parse(P.agora),
          pct = (d) => Math.max(1.5, Math.min(98.5, (d / 14) * 100));
        trocar(
          pista,
          [
            P.androids.map((a) => [a.nome, a.cor, a.proxima, a.whats.map((w) => w.prazo.base)]),
            P.ajustes,
            new Date(agora).getHours(),
          ],
          () => [
            h("h2", null, "Próximos 14 dias"),
            participantes.length
              ? h(
                  "div",
                  { class: "pista" },
                  h("span"),
                  h(
                    "div",
                    { class: "regua" },
                    [
                      ["0%", "Hoje"],
                      ["21.43%", "3 dias"],
                      ["50%", "7 dias"],
                      ["71.43%", "10 dias"],
                      ["100%", "14 dias"],
                    ].map(([l, t]) => h("span", { style: "left:" + l }, t)),
                  ),
                  participantes.flatMap((a) => {
                    const p = pior(a),
                      ate = p.restam,
                      prox = a.proxima ? Math.max(0, (Date.parse(a.proxima) - agora) / 864e5) : null;
                    return [
                      h("b", null, a.nome),
                      h(
                        "div",
                        { class: "via " + a.cor },
                        prox == null && h("em", null, "Aguardando abertura"),
                        prox != null &&
                          ate != null &&
                          h("i", {
                            class: "alerta",
                            title: "Aviso",
                            style: `left:${pct(ate - (14 - P.ajustes.alertaDias))}%`,
                          }),
                        prox != null &&
                          ate != null &&
                          h("i", { title: "Prazo final", style: `left:${pct(ate)}%` }),
                        prox != null &&
                          h("span", {
                            class: "carro",
                            title: "Próxima abertura",
                            style: `left:clamp(22px, ${(prox / 14) * 100}%, calc(100% - 22px))`,
                          }),
                      ),
                    ];
                  }),
                )
              : h("p", { class: "suave" }, "Crie um Android com perfil WhatsApp para ver a agenda."),
            h(
              "p",
              { class: "legenda" },
              [
                ["#7fa8c9", "Próxima abertura"],
                ["#f7c31a", "Aviso"],
                ["#ff6b5c", "Prazo final"],
              ].map(([c, t]) => h("span", null, h("i", { style: "background:" + c }), t)),
              !P.ajustes.rodizio.ativo && h("b", null, "O rodízio está desligado. Estas datas são só a previsão."),
            ),
          ],
        );
      },
    };
  },

  historico() {
    const el = h("div");
    return {
      el,
      atualizar() {
        trocar(el, P.historico, () => {
          const dias = Object.groupBy(P.historico, (e) =>
              new Date(e.em).toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" }),
            ),
            nome = (id) => P.androids.find((a) => a.id === id)?.nome ?? id ?? "GaragePhone";
          return [
            h(
              "div",
              { class: "cab" },
              h("div", null, h("h1", null, "Histórico"), h("p", null, "Os 120 acontecimentos mais recentes.")),
            ),
            Object.entries(dias).map(([d, itens]) =>
              h(
                "section",
                { class: "bloco" },
                h("h2", null, d[0].toUpperCase() + d.slice(1)),
                h(
                  "ul",
                  { class: "historia" },
                  itens.map((e) =>
                    h(
                      "li",
                      null,
                      h("time", null, data(e.em).slice(-5)),
                      h("b", null, nome(e.android)),
                      h("span", { class: e.tipo }, e.texto),
                    ),
                  ),
                ),
              ),
            ),
            !P.historico.length && h("p", null, "Nada aconteceu ainda."),
          ];
        });
      },
    };
  },

  ajustes() {
    const c = {
      meta: numero(1, 60),
      maximoAbertos: numero(1, 15),
      ramReservadaMb: numero(500, 64000),
      custoPorAndroidMb: numero(1000, 16000),
      ramPorAndroidMb: numero(1536, 8192),
    };
    for (const k in c) c[k].value = P.ajustes[k];
    const partida = h("input", { type: "checkbox" });
    partida.checked = P.ajustes.ligarComWindows;
    const inst = h("section", { class: "bloco" }),
      lix = h("section", { class: "bloco" });
    return {
      el: h(
        "div",
        null,
        h("div", { class: "cab" }, h("h1", null, "Ajustes")),
        h(
          "section",
          { class: "bloco" },
          h("h2", null, "Capacidade"),
          h(
            "form",
            {
              onsubmit: (e) => {
                e.preventDefault();
                mandar(
                  "ajustes",
                  {
                    ...Object.fromEntries(Object.entries(c).map(([k, i]) => [k, +i.value])),
                    ligarComWindows: partida.checked,
                  },
                  "Ajustes salvos.",
                  "PATCH",
                );
              },
            },
            h(
              "label",
              { class: "marcar", style: "margin-bottom:18px" },
              partida,
              h(
                "span",
                null,
                h("b", null, "Ligar junto com o Windows"),
                h(
                  "small",
                  null,
                  "Abre os Androids e os WhatsApps cerca de 3 minutos depois que o Windows entra. Se não couberem todos juntos, abre em grupos.",
                ),
              ),
            ),
            h(
              "div",
              { class: "campos" },
              campoDe("Meta de WhatsApps", c.meta),
              campoDe("Androids ligados juntos", c.maximoAbertos, "A memória livre pode reduzir esse número."),
              campoDe(
                "Memória reservada (MB)",
                c.ramReservadaMb,
                "Deixe margem para o sistema e outros programas.",
              ),
              campoDe(
                "Custo estimado por Android (MB)",
                c.custoPorAndroidMb,
                "Inclua o consumo adicional do emulador.",
              ),
              campoDe(
                "Memória dentro do Android (MB)",
                c.ramPorAndroidMb,
                "Padrão dos aparelhos sem configuração própria.",
              ),
            ),
            h("div", { style: "margin-top:18px" }, h("button", { class: "p" }, "Salvar ajustes")),
          ),
        ),
        inst,
        lix,
      ),
      atualizar() {
        trocar(inst, [P.instaladores, P.baixando], () => [
          h("h2", null, "Instaladores guardados"),
          h(
            "p",
            { class: "suave" },
            "Usados pelo perfil WhatsApp. Você também pode instalar pela Play Store e usar Guardar instalador no primeiro Android.",
          ),
          h(
            "div",
            { class: "item" },
            h(
              "div",
              null,
              h("h3", null, "WhatsApp"),
              h("p", null, P.instaladores["com.whatsapp"] ? "Pronto para instalar" : "Ainda não baixado"),
            ),
            botao(
              P.baixando ? "Baixando…" : "Baixar versão atual do site oficial",
              () => mandar("baixar-whatsapp", null, "Download iniciado."),
              { off: P.baixando },
            ),
          ),
          h(
            "div",
            { class: "item" },
            h(
              "div",
              null,
              h("h3", null, "WhatsApp Business"),
              h(
                "p",
                null,
                P.instaladores["com.whatsapp.w4b"]
                  ? "Pronto para instalar"
                  : "Instale pela Play Store em um Android e escolha Guardar instalador na página dele.",
              ),
            ),
          ),
        ]);
        trocar(lix, P.lixeira, () => [
          h("h2", null, "Lixeira"),
          P.lixeira.length
            ? P.lixeira.map((x) =>
                h(
                  "div",
                  { class: "item" },
                  h(
                    "div",
                    null,
                    h("h3", null, x.nome),
                    h("p", null, `${plural(x.whats, "WhatsApp", "WhatsApps")}, aposentado em ${data(x.em)}`),
                  ),
                  botao("Restaurar", () =>
                    mandar("restaurar", { pasta: x.pasta }, x.nome + " voltou para a garagem."),
                  ),
                ),
              )
            : h("p", { class: "suave" }, "Vazia. Androids aposentados ficam aqui e podem voltar."),
        ]);
      },
    };
  },
};
function numero(min, max) {
  return h("input", { type: "number", min, max, step: 1, required: true, inputmode: "numeric" });
}
function campoDe(titulo, el, ajuda) {
  return h("label", { class: "campo" }, h("span", null, titulo), el, ajuda && h("small", null, ajuda));
}

// ---- janelas ---------------------------------------------------------------
function janela(classe, montar) {
  const d = h("dialog", { class: classe });
  montar(d);
  d.addEventListener("close", () => d.remove());
  document.body.append(d);
  d.showModal();
  return d;
}
function formulario(a = null) {
  const usados = new Set(P.androids.filter((x) => x !== a).map((x) => x.nome)),
    livres = P.opcoes.carros.filter((c) => !usados.has(c));
  const sortear = () => livres[Math.floor(Math.random() * livres.length)] ?? "Android " + (P.androids.length + 1);
  let cor = a?.cor ?? P.opcoes.cores[P.androids.length % P.opcoes.cores.length];
  let perfil = a?.perfil ?? "whatsapp";
  let whats = a?.whats.length
    ? a.whats.map(({ id, app, rotulo, telefone: t, instancia }) => ({
        id,
        app,
        rotulo,
        telefone: t ? telefone(t) : "",
        instancia,
      }))
    : P.opcoes.fichasPadrao.map((w) => ({ ...w }));
  janela("", (d) => {
    const nome = h("input", { value: a?.nome ?? sortear(), maxlength: 24, required: true, autocomplete: "off" }),
      linhas = h("div"),
      contas = h("div", { class: "contas" }),
      previa = h("div", { class: "previa" }),
      erro = h("p", { role: "alert" });
    const vagas = P.cabemMais > 0,
      ligar = h("input", { type: "checkbox", checked: vagas, disabled: !vagas }),
      enviar = h("button", { class: "p" }, a ? "Salvar" : "Criar Android");
    const ram = numero(1536, 8192),
      cpu = numero(1, 8);
    ram.required = cpu.required = false;
    ram.value = a?.ramMb ?? "";
    cpu.value = a?.nucleos ?? "";
    ram.placeholder = "Padrão (" + P.ajustes.ramPorAndroidMb + ")";
    cpu.placeholder = "Padrão (" + P.opcoes.nucleos + ")";
    const opcoes = h("div", { class: "opcoes-whats" });
    const pintar = () =>
      previa.replaceChildren(
        h(
          "div",
          { class: `fone ${cor} desligado` },
          h("span", { class: "vidro" }, h("span", { class: "porta" }, h("em", null, nome.value || "Sem nome"))),
        ),
        ...(perfil === "android" ? [fichaAndroid()] : whats.map(placaPrevia)),
      );
    const placaPrevia = (w) => {
      const t = w.telefone.replace(/\D/g, "");
      return placa({ ...w, telefone: t && t.length <= 11 && !w.telefone.startsWith("+") ? "55" + t : t });
    };
    function desenharContas() {
      contas.replaceChildren(
        ...Object.entries(P.opcoes.apps).map(([app, { titulo, maximo }]) => {
          const n = whats.filter((w) => w.app === app).length;
          const mudar = (mais) => {
            if (mais) whats.push({ app, rotulo: "", telefone: "", instancia: "" });
            else
              whats.splice(
                whats.findLastIndex((w) => w.app === app),
                1,
              );
            whats.sort((x, y) => (x.app === y.app ? 0 : x.app === "whatsapp" ? -1 : 1));
            desenharContas();
          };
          return h(
            "div",
            { class: "contador" },
            h("div", null, h("b", null, titulo), h("p", null, `Até ${plural(maximo, "conta", "contas")}`)),
            h(
              "div",
              null,
              h(
                "button",
                {
                  type: "button",
                  "aria-label": `Menos um ${titulo}`,
                  disabled: !n || whats.length === 1,
                  onclick: () => mudar(false),
                },
                "−",
              ),
              h("output", null, String(n)),
              h(
                "button",
                {
                  type: "button",
                  "aria-label": `Mais um ${titulo}`,
                  disabled: n >= maximo,
                  onclick: () => mudar(true),
                },
                "+",
              ),
            ),
          );
        }),
      );
      linhas.replaceChildren(
        ...whats.map((w, i) => {
          const campo = (k, texto, extra) =>
            h("input", {
              value: w[k],
              placeholder: texto,
              "aria-label": `${texto} do número ${i + 1}`,
              maxlength: k === "instancia" ? 60 : 40,
              autocomplete: "off",
              oninput: (e) => {
                w[k] = e.target.value;
                pintar();
              },
              ...extra,
            });
          return h(
            "div",
            { class: "linhaZap" },
            h("b", { class: w.app }, w.app === "business" ? "Business" : "WhatsApp " + (i + 1)),
            campo("telefone", "DDD e número", { type: "tel", inputmode: "tel" }),
            campo("rotulo", "Apelido"),
            campo("instancia", "Instância"),
          );
        }),
      );
      pintar();
    }
    opcoes.append(
      h("fieldset", null, h("legend", null, "Quantos WhatsApps"), contas),
      h(
        "fieldset",
        null,
        h("legend", null, "Números"),
        linhas,
        h(
          "p",
          { class: "suave" },
          a
            ? "Remover uma ficha não apaga a conta do Android."
            : "Use números diferentes. Você pode preencher depois.",
        ),
      ),
    );
    const mudarPerfil = () => {
      opcoes.hidden = perfil !== "whatsapp";
      linhas.querySelectorAll("input").forEach((i) => (i.disabled = opcoes.hidden));
      pintar();
    };
    const perfis = h(
      "fieldset",
      null,
      h("legend", null, "Perfil"),
      h(
        "div",
        { class: "perfis" },
        [
          ["android", "Android padrão", "Use seus próprios apps"],
          ["whatsapp", "WhatsApp", "Até 3 números por Android"],
        ].map(([valor, titulo, descricao]) =>
          h(
            "label",
            null,
            h("input", {
              type: "radio",
              name: "perfil",
              value: valor,
              checked: perfil === valor,
              onchange: () => {
                perfil = valor;
                mudarPerfil();
              },
            }),
            h("span", null, h("b", null, titulo), h("small", null, descricao)),
          ),
        ),
      ),
    );
    nome.addEventListener("input", pintar);
    desenharContas();
    mudarPerfil();
    d.append(
      h(
        "form",
        {
          onsubmit: async (e) => {
            e.preventDefault();
            erro.textContent = "";
            enviar.disabled = true;
            try {
              await api(a ? "PATCH" : "POST", a ? "androids/" + a.id : "androids", {
                nome: nome.value,
                cor,
                perfil,
                ramMb: ram.value ? +ram.value : null,
                nucleos: cpu.value ? +cpu.value : null,
                whats: perfil === "android" ? [] : whats,
                ligar: !a && ligar.checked,
              });
              d.close();
              avisar(a ? "Alterações salvas." : `${nome.value} entrou na garagem.`);
              rapidoAte = Date.now() + 5000;
              await buscar();
            } catch (x) {
              erro.textContent = x.message;
              enviar.disabled = false;
            }
          },
        },
        h("h1", null, a ? "Editar " + a.nome : "Novo Android"),
        h(
          "div",
          { class: "criador" },
          previa,
          h(
            "div",
            { class: "campos-col" },
            h(
              "div",
              { class: "campo" },
              h("label", { for: "nome-android" }, h("b", null, "Nome")),
              h(
                "div",
                { class: "digitar" },
                ((nome.id = "nome-android"), nome),
                h(
                  "button",
                  {
                    type: "button",
                    onclick: () => {
                      nome.value = sortear();
                      pintar();
                    },
                  },
                  "Sortear carro",
                ),
              ),
            ),
            h(
              "fieldset",
              null,
              h("legend", null, "Pintura"),
              h(
                "div",
                { class: "cores" },
                P.opcoes.cores.map((c) =>
                  h(
                    "label",
                    { class: c, title: c },
                    h("input", {
                      type: "radio",
                      name: "cor",
                      value: c,
                      checked: c === cor,
                      "aria-label": c,
                      onchange: () => {
                        cor = c;
                        pintar();
                      },
                    }),
                  ),
                ),
              ),
            ),
            perfis,
            opcoes,
            h("div", { class: "campos" }, campoDe("Memória (MB)", ram), campoDe("Núcleos", cpu)),
            a && h("p", { class: "suave" }, "As alterações de hardware valem na próxima partida."),
            !a &&
              h(
                "label",
                { class: "marcar" },
                ligar,
                h(
                  "span",
                  null,
                  h("b", null, "Ligar e preparar agora"),
                  h(
                    "small",
                    null,
                    vagas
                      ? "Os apps do perfil serão instalados se disponíveis. Ative cada número no Android."
                      : "Sem vaga ou memória agora. Desligue outro Android para ligar este.",
                  ),
                ),
              ),
          ),
        ),
        h(
          "div",
          { class: "rodape" },
          erro,
          h("button", { type: "button", class: "nu", onclick: () => d.close() }, "Cancelar"),
          enviar,
        ),
      ),
    );
  });
}
function aposentar(a) {
  janela("estreito", (d) => {
    const campo = h("input", { autocomplete: "off" }),
      ok = h("button", { class: "perigo", disabled: true }, "Aposentar"),
      erro = h("p", { role: "alert" });
    campo.addEventListener("input", () => {
      ok.disabled = campo.value !== a.nome;
    });
    d.append(
      h(
        "form",
        {
          onsubmit: async (e) => {
            e.preventDefault();
            try {
              await api("POST", `androids/${a.id}/aposentar`, { confirmacao: campo.value });
              d.close();
              avisar(a.nome + " foi para a lixeira.");
              location.hash = "#/";
              await buscar();
            } catch (x) {
              erro.textContent = x.message;
            }
          },
        },
        h("h1", null, `Aposentar ${a.nome}?`),
        h(
          "p",
          null,
          !a.whats.length
            ? "O aparelho e os dados vão para a lixeira. Restaure em Ajustes."
            : `${plural(a.whats.length, "WhatsApp deixa", "WhatsApps deixam")} de ser aberto pelo rodízio e pode desconectar em até 14 dias. Você consegue restaurar em Ajustes.`,
        ),
        campoDe(`Digite ${a.nome} para confirmar`, campo),
        h(
          "div",
          { class: "rodape" },
          erro,
          h("button", { type: "button", class: "nu", onclick: () => d.close() }, "Cancelar"),
          ok,
        ),
      ),
    );
  });
}

// ---- moldura ---------------------------------------------------------------
const ABAS = [
  ["", "Vagas"],
  ["numeros", "Números"],
  ["rodizio", "Rodízio"],
  ["historico", "Histórico"],
  ["ajustes", "Ajustes"],
];
let rotaAtual = null;
function desenhar() {
  if (bloqueado) return;
  if (!P) {
    trocar($("#conteudo"), semRede, () =>
      h(
        "p",
        null,
        semRede ? "Não foi possível conectar. Confira o servidor e a rede privada." : "Abrindo o GaragePhone…",
      ),
    );
    return;
  }
  const [nome, id] = location.hash.replace(/^#\/?/, "").split("/"),
    rota = nome + "/" + (id ?? "");
  if (rota !== rotaAtual) {
    document.body.dataset.rota = nome || "garagem";
    const pagina =
      nome === "android" && P.androids.some((a) => a.id === id)
        ? paginas.android(id)
        : (Object.hasOwn(paginas, nome) && nome !== "android" ? paginas[nome] : paginas.garagem)();
    const primeira = rotaAtual === null;
    rotaAtual = rota;
    tela = pagina;
    chaves.delete($("#conteudo"));
    $("#conteudo").replaceChildren(pagina.el);
    if (!primeira) {
      scrollTo(0, 0);
      $("#conteudo").focus({ preventScroll: true });
    }
  }
  const comWhats = P.androids.some((a) => a.perfil === "whatsapp");
  const zaps = P.androids.flatMap(cadastrados),
    noPrazo = zaps.filter((w) => ["ok", "reserva"].includes(w.prazo.nivel)).length,
    m = P.maquina,
    ligados = P.androids.filter((a) => a.situacao !== "desligado").length;
  trocar($("#abas"), [nome], () =>
    ABAS.map(([r, t]) =>
      h(
        "a",
        { href: "#/" + r, "aria-current": (nome === "android" ? "" : nome) === r ? "page" : null, "data-f": r },
        t,
      ),
    ),
  );
  trocar($("#comandos"), [ligados > 0, P.rodada?.ativa, P.androids.length > 0], () => [
    ligados > 0 &&
      !P.rodada?.ativa &&
      botao("Desligar todos", () => mandar("desligar-todos", null, "Desligando.")),
    P.androids.length > 0 &&
      botao("Abrir todos", () => mandar("abrir-todos", null, "Rodada iniciada."), {
        classe: "p",
        off: P.rodada?.ativa,
      }),
  ]);
  const medidor = (titulo, valor, extra, pct, cheio) =>
    h(
      "div",
      { class: "inst" },
      h("span", null, titulo),
      h("b", { class: "num" }, valor, " ", h("small", null, extra)),
      h("div", { class: "trilho" + (cheio ? " cheio" : "") }, h("i", { style: `width:${pct}%` })),
    );
  trocar(
    $("#instrumentos"),
    [
      comWhats,
      P.androids.length,
      zaps.map((w) => w.prazo.nivel),
      P.ajustes.meta,
      P.ajustes.maximoAbertos,
      ligados,
      P.cabemMais,
      Math.round((m.ramLivreMb ?? 0) / 100),
      Math.round((m.cpu ?? 0) * 20),
      Math.round(m.discoLivreGb ?? 0),
      semRede,
      P.conexao,
    ],
    () => [
      !comWhats && P.conexao && !semRede
        ? medidor(
            "Androids na garagem",
            String(P.androids.length),
            "cadastrados",
            P.androids.length ? (100 * ligados) / P.androids.length : 0,
          )
        : h(
            "div",
            { class: "inst" },
            h(
              "span",
              null,
              semRede
                ? "Sem conexão com o Windows. Tentando de novo."
                : !P.conexao
                  ? "O emulador não está respondendo."
                  : "WhatsApps dentro do prazo",
            ),
            h("b", { class: "num" }, String(noPrazo), " ", h("small", null, `de ${P.ajustes.meta} na meta`)),
            h(
              "div",
              { class: "lugares", "aria-hidden": "true" },
              Array.from({ length: Math.max(P.ajustes.meta, zaps.length) }, (_, i) =>
                h("i", { class: zaps[i]?.prazo.nivel }),
              ),
            ),
          ),
      medidor(
        "Androids ligados",
        String(ligados),
        P.cabemMais ? `cabe mais ${P.cabemMais}` : "sem vaga agora",
        Math.min(100, (ligados / P.ajustes.maximoAbertos) * 100),
      ),
      m.ramTotalMb &&
        medidor(
          "Memória livre",
          virgula(m.ramLivreMb / 1024) + " GB",
          `CPU ${Math.round(m.cpu * 20) * 5}%`,
          (1 - m.ramLivreMb / m.ramTotalMb) * 100,
          m.ramLivreMb < P.ajustes.ramReservadaMb,
        ),
      m.discoLivreGb != null &&
        h(
          "div",
          { class: "inst" },
          h("span", null, "Disco livre no Windows"),
          h("b", { class: "num" }, Math.round(m.discoLivreGb) + " GB"),
        ),
    ],
  );
  const r = P.rodada,
    nomeDe = (x) => P.androids.find((a) => a.id === x)?.nome ?? x;
  trocar($("#rodada"), r?.ativa ? [r.feitos.length, r.espera, r.ids] : null, () =>
    r?.ativa
      ? [
          h(
            "span",
            null,
            `${{ manual: "Abrindo todos", partida: "Ligando com o Windows" }[r.origem] ?? "Rodízio em andamento"}: ${r.feitos.length} de ${r.ids.length}`,
            h(
              "small",
              null,
              r.espera
                ? `Grupo atual fica aberto até ${data(r.espera).slice(-5)}. Depois entra o próximo.`
                : r.ids[r.feitos.length]
                  ? "Agora: " + nomeDe(r.ids[r.feitos.length])
                  : "Finalizando",
            ),
          ),
          botao("Parar rodada", () => mandar("parar-rodada", null, "A rodada para depois do passo atual.")),
        ]
      : [],
  );
  tela.atualizar();
}
addEventListener("hashchange", desenhar);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) buscar();
});
