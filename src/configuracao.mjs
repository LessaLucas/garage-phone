import path from "node:path";
import { freemem, totalmem } from "node:os";
import { randomBytes } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  writeFileSync,
  unlinkSync,
} from "node:fs";
import { Recusa } from "./regras.mjs";

export const raiz = path.resolve(import.meta.dirname, "..");
export const configArquivo = path.join(raiz, "local.json");
export const imagemSDK = "system-images;android-35;google_apis_playstore;x86_64";
export const versao = JSON.parse(readFileSync(path.join(raiz, "package.json"), "utf8")).version;
export const lerJson = (arquivo) => JSON.parse(readFileSync(arquivo, "utf8").replace(/^\uFEFF/, ""));
export function gravarJson(arquivo, valor) {
  const novo = arquivo + "." + randomBytes(8).toString("hex") + ".novo";
  writeFileSync(novo, JSON.stringify(valor, null, 2) + "\n", { flag: "wx", mode: 0o600, flush: true });
  renameSync(novo, arquivo);
}
const dentro = (base, arquivo) => {
  const rel = path.relative(base, arquivo);
  return !rel || (rel !== ".." && !rel.startsWith(".." + path.sep) && !path.isAbsolute(rel));
};
function pasta(v, campo) {
  if (typeof v !== "string" || /[\r\n\0]/.test(v) || !path.isAbsolute(v) || path.parse(v).root === path.resolve(v))
    throw new Recusa("Use uma pasta absoluta para " + campo + ".");
  return path.resolve(v);
}

export function ajustesIniciais(maximoAbertos, total = totalmem(), livre = freemem()) {
  const ampla = total >= 12 * 1024 ** 3 && livre >= (5632 + 2048) * 1024 ** 2;
  return {
    maximoAbertos,
    ramReservadaMb: 2048,
    ramPorAndroidMb: ampla ? 4096 : 2048,
    custoPorAndroidMb: ampla ? 5632 : 3500,
  };
}

export function validarLocal(c) {
  const {
    controleNativo = true,
    porta = 8793,
    enderecos = [],
    gpu = "auto",
    nucleos = 4,
    fuso = "America/Sao_Paulo",
    reservaDiscoGb = 8,
  } = c;
  const diretorio = pasta(c.diretorio, "os dados"),
    sdk = pasta(c.sdk, "o SDK");
  if (
    dentro(raiz, sdk) ||
    dentro(sdk, raiz) ||
    dentro(raiz, diretorio) ||
    dentro(diretorio, raiz) ||
    dentro(sdk, diretorio) ||
    dentro(diretorio, sdk)
  )
    throw new Recusa("Use três pastas separadas para dados, SDK e código.");
  if (
    !Number.isInteger(porta) ||
    porta < 1024 ||
    porta > 65535 ||
    porta === 5037 ||
    (porta >= 5554 && porta <= 5683) ||
    (porta >= 9554 && porta <= 9618)
  )
    throw new Recusa("Escolha uma porta livre de 1024 a 65535 fora das portas do Android.");
  if (
    !Array.isArray(enderecos) ||
    enderecos.some(
      (h) => typeof h !== "string" || h.length > 253 || !/^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63}$/.test(h),
    )
  )
    throw new Recusa(
      "Os endereços remotos precisam ser nomes DNS em minúsculas, sem protocolo, porta ou caminho.",
    );
  if (typeof controleNativo !== "boolean") throw new Recusa("Escolha se o controle nativo deve ser ativado.");
  if (!["auto", "host", "software", "swiftshader"].includes(gpu)) throw new Recusa("Modo de GPU inválido.");
  if (!Number.isInteger(nucleos) || nucleos < 1 || nucleos > 8) throw new Recusa("Escolha de 1 a 8 núcleos.");
  if (!Number.isInteger(reservaDiscoGb) || reservaDiscoGb < 1 || reservaDiscoGb > 100000)
    throw new Recusa("A reserva de disco deve ser de pelo menos 1 GB.");
  try {
    if (typeof fuso !== "string" || !/^([A-Za-z0-9_+-]+\/)*[A-Za-z0-9_+-]+$/.test(fuso)) throw Error();
    new Intl.DateTimeFormat("pt-BR", { timeZone: fuso });
  } catch {
    throw new Recusa("Fuso horário inválido. Use um nome IANA.");
  }
  const bin = process.platform === "win32" ? ".exe" : "";
  return {
    controleNativo,
    porta,
    enderecos,
    gpu,
    nucleos,
    fuso,
    reservaDiscoGb,
    diretorio,
    sdk,
    emulador: c.emulador
      ? pasta(c.emulador, "o executável do emulador")
      : path.join(sdk, "emulator", "emulator" + bin),
    adb: path.join(sdk, "platform-tools", "adb" + bin),
    imagem: imagemSDK.split(";").join(path.sep) + path.sep,
    dados: path.join(diretorio, "dados"),
    avds: path.join(diretorio, "avd"),
    lixeira: path.join(diretorio, "lixeira"),
    instaladores: path.join(diretorio, "instaladores"),
    versao,
  };
}

export function carregar(arquivo = configArquivo) {
  if (!existsSync(arquivo))
    throw new Recusa("Configuração ausente. Execute ferramentas/instalar-windows.ps1 ou use npm run demo.");
  try {
    return validarLocal(lerJson(arquivo));
  } catch (e) {
    if (e instanceof Recusa) throw e;
    throw new Recusa("Confira a sintaxe do arquivo local.json.");
  }
}

// A pasta do usuário deve ser exclusiva. Nunca adote os AVDs de outro painel.
export function prepararPastas(local, inicializar = false) {
  const base = local.diretorio,
    marca = path.join(base, ".garage-phone");
  if (inicializar) mkdirSync(base, { recursive: true, mode: 0o700 });
  if (!existsSync(base) || dentro(realpathSync(raiz), realpathSync(base)))
    throw new Recusa("Confira o diretório de dados externo.");
  if (!existsSync(marca)) {
    if (!inicializar || readdirSync(base).length)
      throw new Recusa("Escolha uma pasta vazia ou já preparada pelo GaragePhone.");
    writeFileSync(marca, randomBytes(6).toString("hex"), { flag: "wx", mode: 0o600 });
  }
  const codigo = readFileSync(marca, "utf8").trim();
  if (!/^[0-9a-f]{12}$/.test(codigo)) throw new Recusa("A identificação da instalação está inválida.");
  for (const p of [local.dados, local.avds, local.lixeira, local.instaladores]) {
    mkdirSync(p, { recursive: true, mode: 0o700 });
    if (!dentro(realpathSync(base), realpathSync(p)))
      throw new Recusa("Uma pasta de trabalho aponta para fora do diretório de dados.");
  }
  local.prefixo = "gp-" + codigo + "-";
  return local;
}

// Impede dois processos de gravar o mesmo catálogo, mesmo usando portas diferentes.
export function reservarPainel(local) {
  const arquivo = path.join(local.dados, "painel.pid");
  if (existsSync(arquivo)) {
    const pid = Number(readFileSync(arquivo, "utf8"));
    if (!Number.isSafeInteger(pid) || pid <= 0) throw new Recusa("Verifique o arquivo painel.pid.");
    try {
      process.kill(pid, 0);
      throw new Recusa("Já há um painel usando estes dados.");
    } catch (e) {
      if (e.code !== "ESRCH") throw e;
    }
    unlinkSync(arquivo);
  }
  writeFileSync(arquivo, String(process.pid), { flag: "wx", mode: 0o600 });
  return () => {
    if (existsSync(arquivo) && readFileSync(arquivo, "utf8") === String(process.pid)) unlinkSync(arquivo);
  };
}
