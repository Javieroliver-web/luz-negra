/** Caracteres que no se dibujan pero que un programa sí lee. */
const ANCHO_CERO = new Set([0x115f, 0x1160, 0x180e, 0x200b, 0x202a, 0x202b, 0x202d, 0x202e, 0x2060, 0x2061, 0x2062, 0x2063, 0x2064, 0x2065, 0x2066, 0x2067, 0x2068, 0x3164, 0xfeff, 0xffa0]);
const esEtiqueta = (n: number) => n >= 0xe0000 && n <= 0xe007f;
/** Selectores de variación: cada uno puede llevar un byte escondido. */
const byteDe = (n: number) => (n >= 0xfe00 && n <= 0xfe0f ? n - 0xfe00 : n >= 0xe0100 && n <= 0xe01ef ? n - 0xe0100 + 16 : -1);
/** Las banderas de Inglaterra, Escocia y Gales se escriben con etiquetas: ahí son normales. */
const BANDERA = /\u{1F3F4}[\u{E0020}-\u{E007E}]{2,8}\u{E007F}/gu;

export interface Invisibles { total: number; mensaje: string }

/** ZWJ y ZWNJ no cuentan: hacen falta en los emojis y en el persa. El guion opcional tampoco: lo pone cualquier editor. */
export function caracteresInvisibles(texto: string): Invisibles {
  let total = 0, mensaje = "", bytes: number[] = [];
  const soltar = () => {
    // Uno suelto es la variante de un emoji o de un ideograma. Varios seguidos no sirven para dibujar nada
    if (bytes.length > 1) {
      total += bytes.length;
      mensaje += new TextDecoder().decode(new Uint8Array(bytes)).replace(/[\p{Cc}\uFFFD]/gu, "");
    }
    bytes = [];
  };
  for (const c of texto.replace(BANDERA, "")) {
    const n = c.codePointAt(0)!, b = byteDe(n);
    if (b >= 0) { bytes.push(b); continue; }
    soltar();
    if (esEtiqueta(n)) {
      total++;
      if (n >= 0xe0020 && n < 0xe007f) mensaje += String.fromCharCode(n - 0xe0000);
    } else if (ANCHO_CERO.has(n)) total++;
  }
  soltar();
  return { total, mensaje };
}

export const sinInvisibles = (texto: string) =>
  [...texto].filter((c) => { const n = c.codePointAt(0)!; return !ANCHO_CERO.has(n) && !esEtiqueta(n) && byteDe(n) < 0 && n !== 0xad; }).join("");
