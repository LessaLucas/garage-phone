import { createServer } from "node:http";
import { readFileSync, existsSync, unlinkSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Garagem } from "./garagem.mjs";
import { Motor } from "./motor.mjs";
import { Recusa } from "./regras.mjs";

import { Acesso, origem } from "./autenticacao.mjs";
import { carregar, raiz, prepararPastas, reservarPainel } from "./configuracao.mjs";
import { limiteApk } from "./apk.mjs";
const ARQUIVOS = {
  "/transmissao.js": ["transmissao.js", "text/javascript"],
  "/": ["index.html", "text/html"],
  "/estilo.css": ["estilo.css", "text/css"],
  "/app.js": ["app.js", "text/javascript"],
  "/icone.svg": ["icone.svg", "image/svg+xml"],
};

async function lerCorpo(req) {
  let t = "";
  req.setEncoding("utf8");
  for await (const parte of req.iterator({ destroyOnReturn: false })) {
    t += parte;
    if (t.length > 32_768) throw new Recusa("Pedido grande demais.");
  }
  if (!t) return {};
  try {
    const c = JSON.parse(t);
    if (c && typeof c === "object" && !Array.isArray(c)) return c;
  } catch {
    /* cai na recusa */
  }
  throw new Recusa("Pedido inválido.");
}

export function criarServidor(g, { demonstracao = false, acesso } = {}) {
  if (demonstracao && (!g.motor.simulado || acesso))
    throw new Recusa("Somente o simulador pode rodar em demonstração.");
  if (!demonstracao && !acesso) throw new Recusa("Configure o acesso ao painel.");
  const acoes = {
    ligar: (id) => g.ligar(id),
    desligar: (id) => g.desligar(id),
    abrir: (id, c) => g.abrir(id, c.app),
    atualizar: (id) => g.atualizarApps(id),
    "instalar-business": (id) => g.instalarBusiness(id),
    "guardar-app": (id, c) => g.guardarApp(id, c.app),
    play: (id, c) => g.abrirPlay(id, c.app),
    entrada: (id, c) => g.entrada(id, c),
    conferir: (id, c) => g.conferir(id, c.zap),
    aposentar: (id, c) => g.aposentar(id, c.confirmacao),
  };
  const gerais = {
    "POST /api/androids": (c) => ({ id: g.criar(c).id }),
    "PATCH /api/ajustes": (c) => g.mudarAjustes(c),
    "POST /api/abrir-todos": () => {
      g.abrirTodos();
    },
    "POST /api/parar-rodada": () => g.pararRodada(),
    "POST /api/desligar-todos": () => g.desligarTodos(),
    "POST /api/baixar-whatsapp": () => {
      g.baixarWhatsapp();
    },
    "POST /api/restaurar": (c) => g.restaurar(c.pasta),
  };
  const servidor = createServer(async (req, res) => {
    const cab = {
      "referrer-policy": "no-referrer",
      "cross-origin-resource-policy": "same-origin",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    };
    const json = (corpo, status = 200) => {
      res.writeHead(status, { ...cab, "content-type": "application/json; charset=utf-8" });
      res.end(JSON.stringify(corpo));
    };
    try {
      const cliente = origem(req, g.local);
      if (!cliente) return json({ erro: "Origem não autorizada." }, 403);
      const url = new URL(req.url, "http://localhost"),
        rota = req.method + " " + url.pathname;
      if (req.method === "GET" && Object.hasOwn(ARQUIVOS, url.pathname)) {
        const [arquivo, tipo] = ARQUIVOS[url.pathname];
        res.writeHead(200, {
          ...cab,
          "content-type": tipo + "; charset=utf-8",
          "x-frame-options": "DENY",
          "content-security-policy":
            "default-src 'self'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'self'",
        });
        return res.end(readFileSync(path.join(raiz, "publico", arquivo)));
      }
      if (req.headers["x-garage-phone"] !== "1") return json({ erro: "Pedido não autorizado." }, 403);
      if (rota === "GET /api/saude")
        return json({ aplicacao: "GaragePhone", versao: g.local.versao, demonstracao });
      if (!demonstracao && rota === "POST /api/entrar") {
        const { senha } = await lerCorpo(req);
        const resultado = await acesso.entrar(senha, cliente.host);
        if (resultado.limite) return json({ erro: "Aguarde um minuto antes de tentar novamente." }, 429);
        if (!resultado.id) return json({ erro: "Senha incorreta." }, 401);
        cab["set-cookie"] = cliente.cookie(resultado.id);
        return json({ ok: true });
      }
      const sessao = acesso?.validar(cliente.id, cliente.host);
      if (!demonstracao && !sessao) return json({ erro: "Entre para acessar o painel." }, 401);
      if (rota === "POST /api/sair" && !demonstracao) {
        acesso.sair(cliente.id);
        cab["set-cookie"] = cliente.cookie("");
        return json({ ok: true });
      }
      if (rota === "GET /api/painel") return json({ ...g.painel(), demonstracao });
      const lerPedido = async () => {
        const corpo = await lerCorpo(req);
        if (sessao?.aborted) throw new Recusa("Sessão encerrada.");
        return corpo;
      };
      if (Object.hasOwn(gerais, rota)) {
        const r = await gerais[rota](await lerPedido());
        return json({ ok: true, ...(r?.id ? { id: r.id } : {}) });
      }
      const [, id, acao] = /^\/api\/androids\/([a-z0-9-]+)(?:\/([a-z-]+))?$/.exec(url.pathname) ?? [];
      if (id && !acao && req.method === "PATCH") {
        g.editar(id, await lerPedido());
        return json({ ok: true });
      }
      if (id && acao === "apk" && req.method === "POST") {
        const tamanho = Number(req.headers["content-length"]);
        if (
          req.headers["content-type"] !== "application/vnd.android.package-archive" ||
          !Number.isSafeInteger(tamanho) ||
          tamanho > limiteApk ||
          tamanho < 4
        )
          return json({ erro: "Use um APK de até 320 MB." }, 413);
        const tarefa = g.instalarApk(id, req.iterator({ destroyOnReturn: false }), tamanho, sessao);
        await tarefa.fim;
        if (tarefa.erro) throw new Recusa(tarefa.erro);
        return json({ ok: true });
      }
      if (id && acao === "ao-vivo" && req.method === "GET") {
        const fim = new AbortController();
        const cancelar = () => fim.abort();
        sessao?.addEventListener("abort", cancelar, { once: true });
        res.once("close", () => fim.abort());
        const prazo = setTimeout(() => fim.abort(), 8000);
        let ocupado = false,
          ultimo,
          timer,
          proximo = 0;
        fim.signal.addEventListener("abort", () => clearTimeout(timer), { once: true });
        // Cada navegador recebe no máximo um quadro pendente. Descartar quadros
        // antigos evita acumular segundos de atraso quando a rede fica lenta.
        const enviar = (png) => {
          if (fim.signal.aborted) return;
          if (ocupado || timer) {
            ultimo = png;
            return;
          }
          const espera = proximo - performance.now();
          if (espera > 1) {
            ultimo = png;
            timer = setTimeout(() => {
              timer = null;
              const imagem = ultimo;
              ultimo = null;
              enviar(imagem);
            }, espera);
            return;
          }
          proximo = performance.now() + 34;
          if (!res.headersSent) {
            clearTimeout(prazo);
            res.writeHead(200, { ...cab, "content-type": "application/octet-stream", "x-accel-buffering": "no" });
          }
          const tam = Buffer.alloc(4);
          tam.writeUInt32BE(png.length);
          ocupado = true;
          res.write(tam);
          res.write(png, (erro) => {
            if (erro) {
              fim.abort();
              return;
            }
            ocupado = false;
            if (ultimo) {
              const imagem = ultimo;
              ultimo = null;
              enviar(imagem);
            }
          });
        };
        try {
          await g.transmitir(id, enviar, fim.signal);
        } catch (e) {
          if (e instanceof Recusa && !res.headersSent) throw e;
        } finally {
          sessao?.removeEventListener("abort", cancelar);
          clearTimeout(prazo);
          fim.abort();
        }
        if (!res.headersSent) res.writeHead(204, cab);
        return res.end();
      }
      if (id && acao === "tela" && req.method === "GET") {
        const t = await g.tela(id, url.searchParams.has("miniatura"));
        if (sessao?.aborted) return json({ erro: "Sessão encerrada." }, 401);
        if (url.searchParams.get("marca") === t.marca) {
          res.writeHead(204, cab);
          return res.end();
        }
        res.writeHead(200, { ...cab, "content-type": t.tipo, "x-marca": t.marca });
        return res.end(t.dados);
      }
      if (id && req.method === "POST" && Object.hasOwn(acoes, acao ?? "")) {
        g.achar(id);
        await acoes[acao](id, await lerPedido());
        return json({ ok: true });
      }
      return json({ erro: "Não encontrado." }, 404);
    } catch (e) {
      if (!(e instanceof Recusa)) console.error("Falha HTTP", e.code ?? e.name);
      if (!res.headersSent)
        json(
          { erro: e instanceof Recusa ? e.message : "Algo inesperado aconteceu. Tente de novo." },
          e instanceof Recusa ? 409 : 500,
        );
      else res.end();
    }
  });
  return servidor;
}

export async function iniciarPainel(local) {
  prepararPastas(local);
  const liberar = reservarPainel(local);
  process.once("exit", liberar);
  const acesso = new Acesso(local);
  const g = new Garagem(local, new Motor(local));
  const servidor = criarServidor(g, { acesso });
  await new Promise((ok, erro) => {
    servidor.once("error", erro);
    servidor.listen(local.porta, "127.0.0.1", ok);
  });
  const parar = g.iniciar();
  console.log("GaragePhone em http://127.0.0.1:" + local.porta);
  const encerrar = () => {
    parar();
    acesso.fechar();
    servidor.close(() => process.exit(0));
    servidor.closeAllConnections();
  };
  // Somente comandos locais da mesma conta do Windows. Sem segredo na linha de comando.
  setInterval(() => {
    for (const comando of ["parar", "partida"]) {
      const arquivo = path.join(local.dados, comando + ".json");
      if (!existsSync(arquivo)) continue;
      try {
        const pedido = JSON.parse(readFileSync(arquivo, "utf8"));
        unlinkSync(arquivo);
        if (pedido.pid !== process.pid || Math.abs(Date.now() - pedido.em) > 30000) continue;
        if (comando === "partida") g.partida();
        else if (g.ocupada()) console.error("Há operações em curso. Tente atualizar depois.");
        else encerrar();
      } catch {
        console.error("Comando local indisponível.");
      }
    }
  }, 1000).unref();
  process.once("SIGINT", encerrar);
  process.once("SIGTERM", encerrar);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    await iniciarPainel(carregar());
  } catch (e) {
    console.error(
      e instanceof Recusa
        ? e.message
        : e.code === "EADDRINUSE"
          ? "A porta do painel já está em uso."
          : "Não foi possível iniciar. Execute npm run diagnostico e confira o cadastro.",
    );
    process.exitCode = 1;
  }
}
