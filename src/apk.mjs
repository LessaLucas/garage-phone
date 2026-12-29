import { mkdtemp, open, rm } from "node:fs/promises";
import path from "node:path";
import { Recusa } from "./regras.mjs";

export const limiteApk = 320 * 1024 * 1024;

// O nome do arquivo nunca é recebido do cliente. O Android verifica o pacote na instalação.
export async function salvarApk(fluxo, destino, esperado) {
  if (esperado != null && (!Number.isSafeInteger(esperado) || esperado < 4 || esperado > limiteApk))
    throw new Recusa("Escolha um APK de até 320 MB.");
  const arquivo = await open(destino, "wx", 0o600);
  try {
    let total = 0;
    const cab = Buffer.alloc(4);
    for await (const parte of fluxo) {
      const dados = Buffer.from(parte);
      if (total < 4) dados.copy(cab, total, 0, 4 - total);
      total += dados.length;
      if (total > limiteApk) throw new Recusa("O limite por APK é 320 MB.");
      if (total >= 4 && cab.readUInt32LE() !== 0x04034b50) throw new Recusa("O arquivo não parece ser um APK.");
      await arquivo.writeFile(dados);
    }
    if (total < 4 || (esperado != null && total !== esperado))
      throw new Recusa("Transferência do APK incompleta.");
    return total;
  } finally {
    await arquivo.close();
  }
}

export async function comApk(local, fluxo, tamanho, usar) {
  const dir = await mkdtemp(path.join(local.dados, "apk-"));
  try {
    const arquivo = path.join(dir, "app.apk");
    await salvarApk(fluxo, arquivo, tamanho);
    return await usar(arquivo);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export function linkOficial(html) {
  const limpo = html.replaceAll("\\u002F", "/").replaceAll("\\/", "/").replaceAll("&amp;", "&");
  for (const [link] of limpo.matchAll(/https:\/\/[^\s"'<>]+?\.apk(?:\?[^\s"'<>]*)?(?=["'<>\s]|$)/gi)) {
    if (!URL.canParse(link)) continue;
    const url = new URL(link);
    if (
      !url.port &&
      !url.username &&
      !url.password &&
      /^(?:[a-z0-9-]+\.)*whatsapp\.(?:net|com)$/.test(url.hostname)
    )
      return url;
  }
  throw new Recusa("O site oficial não ofereceu o APK agora. Instale pela Play Store e guarde o instalador.");
}
