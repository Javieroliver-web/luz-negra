/** Caracteres que no se dibujan pero que un programa sí lee. */
const ETIQUETA = (n: number) => n >= 0xe0020 && n <= 0xe007e;
const ANCHO_CERO = new Set([0x200b, 0x2060, 0x2061, 0x2062, 0x2063, 0x2064, 0xfeff, 0x202a, 0x202b, 0x202d, 0x202e, 0x2066, 0x2067, 0x2068]);

export interface Invisibles { total: number; mensaje: string }

/** ZWJ y ZWNJ no cuentan: hacen falta en los emojis y en el persa. El guion opcional tampoco: lo pone cualquier editor. */
export function caracteresInvisibles(texto: string): Invisibles {
  let total = 0, mensaje = "";
  for (const c of texto) {
    const n = c.codePointAt(0)!;
    if (ETIQUETA(n)) { total++; mensaje += String.fromCharCode(n - 0xe0000); }
    else if (ANCHO_CERO.has(n)) total++;
  }
  return { total, mensaje };
}

export const sinInvisibles = (texto: string) =>
  [...texto].filter((c) => { const n = c.codePointAt(0)!; return !ANCHO_CERO.has(n) && !(n >= 0xe0000 && n <= 0xe007f) && n !== 0xad; }).join("");
