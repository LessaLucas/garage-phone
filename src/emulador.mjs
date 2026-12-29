// Subconjunto de lib/emulator_controller.proto do Android Emulator.
// HTTP/2 local. O navegador nunca recebe o endereço nem a credencial do emulador.
import { connect, sensitiveHeaders } from "node:http2";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { setTimeout as pausa } from "node:timers/promises";
import { crc32, deflate } from "node:zlib";
import { promisify } from "node:util";
import { Recusa } from "./regras.mjs";

const comprimir = promisify(deflate);

function parte(nome, dados) {
  const buf = Buffer.allocUnsafe(dados.length + 12);
  buf.writeUInt32BE(dados.length);
  buf.write(nome, 4, "ascii");
  dados.copy(buf, 8);
  buf.writeUInt32BE(crc32(buf.subarray(4, -4)), buf.length - 4);
  return buf;
}
const assinatura = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const final = parte("IEND", Buffer.alloc(0));

// Compactar localmente com prioridade à latência. Uma linha sem filtro por vez.
export async function codificar(rgba, largura, altura) {
  const bytes = largura * 4;
  if (!largura || !altura || rgba.length !== bytes * altura) throw erro();
  const cab = Buffer.alloc(13);
  cab.writeUInt32BE(largura);
  cab.writeUInt32BE(altura, 4);
  cab[8] = 8;
  cab[9] = 6;
  const linhas = Buffer.allocUnsafe((bytes + 1) * altura);
  for (let i = 0; i < altura; i++) {
    const pos = i * (bytes + 1);
    linhas[pos] = 0;
    rgba.copy(linhas, pos + 1, i * bytes, (i + 1) * bytes);
  }
  const dados = await comprimir(linhas, { level: 1 });
  return Buffer.concat([assinatura, parte("IHDR", cab), parte("IDAT", dados), final]);
}

export const portaControle = (a) => 9554 + (a.porta - 5554) / 2;
const erro = () => new Recusa("O controle nativo não respondeu. Reabra a tela do Android.");
export async function descobrir(
  a,
  pasta = process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, "Temp", "avd", "running"),
) {
  if (!pasta) return null;
  for (const nome of await readdir(pasta).catch(() => [])) {
    if (!/^pid_\d+\.ini$/.test(nome)) continue;
    try {
      process.kill(Number(nome.slice(4, -4)), 0);
    } catch {
      continue;
    }
    const dados = await readFile(path.join(pasta, nome), "utf8").catch(() => "");
    const ini = Object.fromEntries(
      dados.split(/\r?\n/).map((l) => [l.split("=")[0], l.slice(l.indexOf("=") + 1)]),
    );
    if (
      ini["avd.id"] === a.id &&
      Number(ini["port.serial"]) === a.porta &&
      Number(ini["grpc.port"]) === portaControle(a) &&
      ini["grpc.token"]
    ) {
      return { porta: portaControle(a), token: ini["grpc.token"] };
    }
  }
  return null;
}

// Só campos positivos de 32 bits e mensagens de comprimento delimitado.
function inteiro(n) {
  const bytes = [];
  while (n >= 128) {
    bytes.push((n & 127) | 128);
    n >>>= 7;
  }
  return [...bytes, n];
}
const num = (campo, n) => [campo * 8, ...inteiro(n)];
const bloco = (campo, bytes) => [campo * 8 + 2, ...inteiro(bytes.length), ...bytes];
const toque = (x, y, ativo) => bloco(1, [...num(1, x), ...num(2, y), ...num(4, ativo ? 512 : 0)]);
const teclas = {
  voltar: "GoBack",
  inicio: "GoHome",
  recentes: "AppSwitch",
  apagar: "Backspace",
  enter: "Enter",
  tab: "Tab",
  cima: "ArrowUp",
  baixo: "ArrowDown",
  esquerda: "ArrowLeft",
  direita: "ArrowRight",
};

function quadro(payload) {
  const buf = Buffer.alloc(5 + payload.length);
  buf.writeUInt32BE(payload.length, 1);
  buf.set(payload, 5);
  return buf;
}

// Uma resposta gRPC pode ocupar vários pacotes HTTP/2, ou compartilhar um pacote.
export async function* mensagens(fluxo) {
  const cab = Buffer.alloc(5);
  let corpo,
    pos = 0;
  for await (const parte of fluxo) {
    let i = 0;
    while (i < parte.length) {
      const alvo = corpo ?? cab;
      const n = Math.min(alvo.length - pos, parte.length - i);
      parte.copy(alvo, pos, i, i + n);
      i += n;
      pos += n;
      if (pos !== alvo.length) continue;
      pos = 0;
      if (corpo) {
        yield corpo;
        corpo = null;
        continue;
      }
      const tam = cab.readUInt32BE(1);
      if (cab[0] || tam > 16 * 1024 * 1024) throw erro();
      if (tam) corpo = Buffer.allocUnsafe(tam);
    }
  }
  if (pos || corpo) throw erro();
}

export function imagem(buf) {
  let i = 0;
  const ler = () => {
    let v = 0;
    for (let k = 0; i < buf.length && k < 10; k++) {
      const b = buf[i++];
      v += (b & 127) * 2 ** (k * 7);
      if (b < 128) return v;
    }
    throw erro();
  };
  while (i < buf.length) {
    const tipo = ler();
    if (tipo % 8 === 0) ler();
    else if (tipo % 8 === 2) {
      const tam = ler();
      if (i + tam > buf.length) throw erro();
      if (tipo === 34) return buf.subarray(i, i + tam);
      i += tam;
    } else throw erro();
  }
  return null;
}

export class Controle {
  #sessao;
  #token;
  #dedo;
  #fila = Promise.resolve();
  constructor({ porta, token }) {
    this.#token = token;
    this.#sessao = connect("http://127.0.0.1:" + porta, { settings: { initialWindowSize: 8 * 1024 * 1024 } });
    this.#sessao.on("error", () => this.fechar());
    this.#sessao.on("close", () => clearTimeout(this.#dedo?.timer));
  }
  get fechado() {
    return this.#sessao.closed || this.#sessao.destroyed;
  }
  fechar() {
    clearTimeout(this.#dedo?.timer);
    this.#sessao.destroy();
  }
  async *#rpc(metodo, dados, signal) {
    const fluxo = this.#sessao.request(
      {
        ":method": "POST",
        ":path": "/android.emulation.control.EmulatorController/" + metodo,
        "content-type": "application/grpc",
        te: "trailers",
        authorization: "Bearer " + this.#token,
        [sensitiveHeaders]: ["authorization"],
      },
      { signal },
    );
    let status;
    const verificar = (h) => {
      status = h["grpc-status"] ?? status;
    };
    fluxo.on("response", verificar);
    fluxo.on("trailers", verificar);
    fluxo.end(quadro(dados));
    try {
      yield* mensagens(fluxo);
      if (status !== "0") throw erro();
    } finally {
      fluxo.close();
    }
  }
  async *telas(signal) {
    // A tela do Android permanece em 720 × 1280. Apenas a prévia é reduzida
    // para o tamanho do painel. O motor ADB continua disponível para AVDs antigos.
    let anterior;
    for await (const msg of this.#rpc(
      "streamScreenshot",
      [...num(1, 1), ...num(3, 450), ...num(4, 800)],
      signal,
    )) {
      const rgba = imagem(msg);
      if (!rgba?.length || anterior?.equals(rgba)) continue;
      anterior = rgba;
      yield await codificar(rgba, 450, 800);
    }
  }
  async #enviar(metodo, dados) {
    for await (const resposta of this.#rpc(metodo, dados, AbortSignal.timeout(2500))) {
      if (resposta.length) throw erro();
    }
  }
  entrada(e) {
    const pedido = this.#fila.then(() => this.#executar(e));
    this.#fila = pedido.catch(() => {});
    return pedido;
  }
  async #executar(e) {
    if (e.tipo === "tecla" || e.tipo === "texto") {
      const texto = e.tipo === "texto";
      return this.#enviar("sendKey", [
        ...num(2, 2),
        ...bloco(texto ? 5 : 4, Buffer.from(texto ? e.texto : teclas[e.tecla])),
      ]);
    }
    const enviar = (x, y, ativo) => this.#enviar("sendTouch", toque(x, y, ativo));
    const { x, y } = e;
    if (e.tipo === "dedo") {
      if (e.fase === "inicio" && this.#dedo) throw new Recusa("A tela já está sendo controlada.");
      if (e.fase !== "inicio" && this.#dedo?.id !== e.id) return;
      const anterior = this.#dedo;
      clearTimeout(anterior?.timer);
      this.#dedo = null;
      if (e.fase !== "fim") {
        const timer = setTimeout(() => this.entrada({ ...e, fase: "fim" }).catch(() => {}), 3500);
        this.#dedo = { id: e.id, timer, x, y, inicio: anterior?.inicio ?? performance.now() };
      } else {
        // Um clique rápido não pode começar e terminar no mesmo ciclo do Android.
        const falta = 36 - (performance.now() - anterior.inicio);
        if (falta > 0) await pausa(falta);
        if (anterior.x !== x || anterior.y !== y) {
          try {
            await enviar(x, y, true);
          } finally {
            await enviar(x, y, false);
          }
          return;
        }
      }
      return enviar(x, y, e.fase !== "fim");
    }
    if (this.#dedo) throw new Recusa("Solte a tela antes de outro gesto.");
    const arraste = e.tipo === "arraste";
    await enviar(x, y, true);
    try {
      if (arraste)
        for (let n = 1; n <= 10; n++) {
          await pausa(14);
          await enviar(Math.round(x + ((e.x2 - x) * n) / 10), Math.round(y + ((e.y2 - y) * n) / 10), true);
        }
      else await pausa(e.tipo === "segurar" ? 800 : 45);
    } finally {
      await enviar(arraste ? e.x2 : x, arraste ? e.y2 : y, false);
    }
  }
}
