import { buscarOrdenes } from "./ordenes";

/** Los datos del archivo que escribe una persona. De los demás (fechas, programas, códigos) solo interesa si llevan una orden. */
const CAMPOS: Record<string, string> = {
  "dc:title": "Título del archivo", "dc:creator": "Autor", "dc:description": "Descripción del archivo", "dc:subject": "Palabras clave", "pdf:keywords": "Palabras clave",
};
const MAXIMO = 300_000, VENTANA = 2_000, SOLAPE = 400;
const ENTIDADES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const letraDe = (n: number) => (n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : "");
const sinEntidades = (t: string) => t.replace(/&(?:#x([\da-f]{1,6})|#(\d{1,7})|(amp|lt|gt|quot|apos));/gi, (_, h, d, n) => (n ? ENTIDADES[n.toLowerCase()] : letraDe(parseInt(h ?? d, h ? 16 : 10))));

/** Todo lo que hay escrito en unos metadatos XMP. `sitio` falta en los campos que no son para leer. */
export function textosDeXmp(xml: string): { sitio?: string; texto: string }[] {
  const salida: { sitio?: string; texto: string }[] = [];
  const poner = (campo: string, crudo: string) => {
    const texto = sinEntidades(crudo).trim(), sitio = CAMPOS[campo.toLowerCase()];
    if (texto) salida.push(sitio ? { sitio, texto } : { texto });
  };
  let campo = "";
  for (const trozo of xml.slice(0, MAXIMO).replaceAll("<![CDATA[", "").replaceAll("]]>", "").split("<")) {
    const fin = trozo.indexOf(">"), etiqueta = fin < 0 ? trozo : trozo.slice(0, fin), nombre = /^[\w:.-]+/.exec(etiqueta)?.[0];
    // Los valores van dentro de listas (rdf:Alt, rdf:li): el nombre que cuenta es el del campo que las lleva
    if (nombre && !/^rdf:/i.test(nombre)) campo = nombre;
    if (nombre) for (const [, atributo, a, b] of etiqueta.matchAll(/\s([\w:.-]+)=(?:"([^"]*)"|'([^']*)')/g)) poner(atributo, a ?? b);
    if (fin >= 0) poner(campo, trozo.slice(fin + 1));
  }
  return salida;
}

/** El texto de un archivo adjunto, o `null` si no es de texto: otro PDF, un Word, una imagen… */
export function textoDeAdjunto(bytes: Uint8Array): string | null {
  const b = bytes.subarray(0, MAXIMO);
  if (b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46) return null;
  if ((b[0] === 0xff && b[1] === 0xfe) || (b[0] === 0xfe && b[1] === 0xff)) return new TextDecoder(b[0] === 0xff ? "utf-16le" : "utf-16be").decode(b);
  if (b.some((x) => x < 9 || (x > 13 && x < 32))) return null;
  // `stream`: si el corte cae en mitad de una letra, no es un error
  try { return new TextDecoder("utf-8", { fatal: true }).decode(b, { stream: true }); } catch { return new TextDecoder("windows-1252").decode(b); }
}

/** Busca órdenes en un texto de cualquier largo y devuelve el trozo que las lleva, o el principio si no hay. */
export function buscarEnLargo(largo: string): { texto: string; ordenes: string[] } {
  const t = largo.trim().slice(0, MAXIMO);
  for (let i = 0; i === 0 || i + SOLAPE < t.length; i += VENTANA - SOLAPE) {
    const texto = t.slice(i, i + VENTANA), ordenes = buscarOrdenes(texto);
    if (ordenes.length) return { texto, ordenes };
  }
  return { texto: t.slice(0, VENTANA), ordenes: [] };
}

export const soloLetras = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
/** ¿Se lee ese dato también en la hoja? Con menos de cuatro letras puede coincidir por casualidad. */
export function saleEn(dato: string, hojaEnLetras: string): boolean {
  const d = soloLetras(dato);
  return d.length >= 4 && hojaEnLetras.includes(d);
}
