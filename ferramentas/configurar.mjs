import { existsSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import {
  ajustesIniciais,
  carregar,
  configArquivo,
  prepararPastas,
  validarLocal,
  lerJson,
  raiz,
} from "../src/configuracao.mjs";
import { validarAjustes } from "../src/regras.mjs";
import path from "node:path";

try {
  const { values } = parseArgs({
    options: {
      sdk: { type: "string" },
      diretorio: { type: "string" },
      porta: { type: "string" },
      maximo: { type: "string" },
      emulador: { type: "string" },
    },
  });
  if (existsSync(configArquivo)) {
    const atual = carregar();
    if (
      (values.diretorio && path.resolve(values.diretorio) !== atual.diretorio) ||
      (values.sdk && path.resolve(values.sdk) !== atual.sdk) ||
      (values.emulador && path.resolve(values.emulador) !== atual.emulador) ||
      (values.porta && Number(values.porta) !== atual.porta)
    )
      throw Error("Já existe local.json com outras opções. Confira o arquivo antes de continuar.");
    prepararPastas(atual);
    console.log("Configuração existente preservada.");
  } else {
    const dados = {
      ...lerJson(path.join(raiz, "local.exemplo.json")),
      sdk: values.sdk,
      ...(values.emulador ? { emulador: values.emulador } : {}),
      diretorio: values.diretorio,
      porta: Number(values.porta ?? 8793),
    };
    const ajustes = validarAjustes(ajustesIniciais(Number(values.maximo ?? 1)));
    const local = prepararPastas(validarLocal(dados), true);
    const cadastro = path.join(local.dados, "garage-phone.json");
    if (!existsSync(cadastro)) {
      writeFileSync(cadastro, JSON.stringify({ versao: 1, ajustes, androids: [] }, null, 2) + "\n", {
        flag: "wx",
        mode: 0o600,
      });
    }
    writeFileSync(configArquivo, JSON.stringify(dados, null, 2) + "\n", { flag: "wx", mode: 0o600 });
    console.log("Configuração criada. Defina a senha com npm run senha.");
  }
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
}
