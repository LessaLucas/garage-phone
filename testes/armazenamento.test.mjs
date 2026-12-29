import assert from "node:assert/strict";
import { readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { Motor } from "../src/motor.mjs";
import { AJUSTES } from "../src/regras.mjs";
import { localDeTeste } from "./simulador.mjs";

test("novos Androids têm 16 GB internos e a partida preserva os aparelhos existentes", async (t) => {
  const local = localDeTeste();
  t.after(() => rm(local.avds, { recursive: true, force: true }));
  const motor = new Motor({ ...local, sdk: local.avds, nucleos: 4, imagem: "teste" });
  const android = { id: "gp-01" };
  const config = join(local.avds, android.id + ".avd", "config.ini");
  const ajustes = { ...AJUSTES, ramPorAndroidMb: 4096 };

  await motor.prepararAvd(android, ajustes);
  const novo = await readFile(config, "utf8");
  assert.match(novo, /^disk\.dataPartition\.size=16G$/m);
  assert.match(novo, /^hw\.ramSize=4096$/m);

  const antigo = novo.replace("size=16G", "size=6G");
  await writeFile(config, antigo);
  await motor.prepararAvd(android, ajustes);
  assert.equal(await readFile(config, "utf8"), antigo);
});
