import { createServer } from "node:net";
import { portaControle } from "./emulador.mjs";

export function portaLivre(porta) {
  return new Promise((resolve) => {
    const servidor = createServer();
    servidor.once("error", () => resolve(false));
    servidor.listen({ port: porta, host: "127.0.0.1", exclusive: true }, () =>
      servidor.close(() => resolve(true)),
    );
  });
}
export async function portasLivres(a) {
  const portas = [a.porta, a.porta + 1, portaControle(a)];
  return (await Promise.all(portas.map(portaLivre))).every(Boolean);
}
