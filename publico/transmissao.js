// O corpo é uma sequência de PNGs com prefixo de 4 bytes (big endian).
export async function transmitir(id, signal, mostrar) {
  const resposta = await fetch(`/api/androids/${id}/ao-vivo`, { headers: { "x-garage-phone": "1" }, signal });
  if (resposta.status !== 200 || !resposta.body) return;
  const leitor = resposta.body.getReader();
  const cab = new Uint8Array(4);
  let png = null,
    pos = 0;
  try {
    for (;;) {
      const { value, done } = await leitor.read();
      if (done) return;
      let i = 0;
      while (i < value.length) {
        const alvo = png ?? cab,
          n = Math.min(alvo.length - pos, value.length - i);
        alvo.set(value.subarray(i, i + n), pos);
        i += n;
        pos += n;
        if (pos !== alvo.length) continue;
        pos = 0;
        if (png) {
          mostrar(new Blob([png], { type: "image/png" }));
          png = null;
        } else {
          const tam = new DataView(cab.buffer).getUint32(0);
          if (!tam || tam > 16 * 1024 * 1024) throw new Error("Imagem inválida.");
          png = new Uint8Array(tam);
        }
      }
    }
  } finally {
    await leitor.cancel().catch(() => {});
  }
}
