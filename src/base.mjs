export const DIA = 86_400_000;
export const LIMITE_DIAS = 14;

export class Recusa extends Error {}
export const recusar = (m) => {
  throw new Recusa(m);
};
export const inteiro = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
export const hora = (v) => /^([01]\d|2[0-3]):[0-5]\d$/.test(v ?? "");
export const texto = (v, max, campo) => {
  const t = typeof v === "string" ? v.trim().replace(/\s+/g, " ") : "";
  if (t.length > max || /[\p{Cc}]/u.test(t)) recusar(`${campo}: use até ${max} caracteres.`);
  return t;
};
