import { buscarOrdenes } from "./ordenes";
import { caracteresInvisibles, type Invisibles } from "./unicode";

const RDF = "http://www.w3.org/1999/02/22-rdf-syntax-ns#", DC = "http://purl.org/dc/elements/1.1/", PDF = "http://ns.adobe.com/pdf/1.3/", XAP = "http://ns.adobe.com/xap/1.0/";
/** Los datos del archivo que escribe una persona. Cuenta el espacio de nombres: el nombre corto (`dc:`) lo elige quien hace el archivo. */
const CAMPOS = new Map([
  [`${DC}title`, "Título del archivo"], [`${DC}creator`, "Autor"], [`${DC}description`, "Descripción del archivo"], [`${DC}subject`, "Palabras clave"], [`${PDF}keywords`, "Palabras clave"],
]);
/** Los que rellenan los programas (cuál es, historial, fuentes, colores): solo interesan si llevan una orden o son larguísimos. */
const DE_PROGRAMAS = /^(adobe:ns:meta\/xmptk|http:\/\/ns\.adobe\.com\/(pdf\/1\.3\/producer|xap\/1\.0\/(creatortool|(stype|g|t)\/.*))|http:\/\/www\.aiim\.org\/pdfa\/ns\/.*)$/i;
const MAXIMO = 300_000, VENTANA = 2_000, SOLAPE = 400;
/** Un título, un texto alternativo o el nombre de un programa más largo que esto ya no es corriente. */
export const DATO_LARGO = 300;
const ENTIDADES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const letraDe = (n: number) => (n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : "");
const sinEntidades = (t: string) => t.replace(/&(?:#x([\da-f]{1,6})|#(\d{1,7})|(amp|lt|gt|quot|apos));/gi, (_, h, d, n) => (n ? ENTIDADES[n.toLowerCase()] : letraDe(parseInt(h ?? d, h ? 16 : 10))));
/** Tres palabras o más. Un identificador o una miniatura en base64 no lo son. */
const esFrase = (t: string) => t.split(/\s+/).filter((p) => p.length <= 30 && /\p{L}{2}/u.test(p)).length >= 3;

/**
 * Todo lo que hay escrito en unos metadatos XMP. `sitio` falta en lo que no es para leer: fechas, identificadores, programas.
 * No usa el lector de XML del navegador a propósito: ante un XML mal hecho se rinde, y un programa que lea el texto a lo bruto no.
 */
export function textosDeXmp(xml: string): { sitio?: string; texto: string }[] {
  const salida: { sitio?: string; texto: string }[] = [];
  const x = xml.slice(0, MAXIMO).replaceAll("\0", "").replaceAll("<![CDATA[", "").replaceAll("]]>", "");
  // Un nombre corto puede apuntar a más de un sitio según dónde se use: valen todos
  const espacios = new Map([["rdf", [RDF]], ["dc", [DC]], ["pdf", [PDF]], ["xmp", [XAP]], ["x", ["adobe:ns:meta/"]]]);
  for (const [, corto = "", a, b] of x.matchAll(/\sxmlns(?::([\w.-]+))?\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) espacios.set(corto, [...new Set([...(espacios.get(corto) ?? []), a ?? b])]);
  const partes = (nombre: string) => { const i = nombre.indexOf(":"); return { local: nombre.slice(i + 1), donde: espacios.get(nombre.slice(0, Math.max(i, 0))) ?? [] }; };
  const poner = (campo: string, crudo: string) => {
    const texto = sinEntidades(crudo).trim();
    if (!texto) return;
    const { local, donde } = partes(campo), claves = donde.map((d) => d + local.toLowerCase());
    let sitio = claves.map((c) => CAMPOS.get(c)).find(Boolean);
    if (!sitio && esFrase(texto) && (texto.length > DATO_LARGO || !claves.some((c) => DE_PROGRAMAS.test(c)))) sitio = `Metadatos del archivo${local ? `, campo «${local}»` : ""}`;
    salida.push(sitio ? { sitio, texto } : { texto });
  };
  let campo = "";
  for (const trozo of x.split("<")) {
    const nombre = /^[\w:.-]+/.exec(trozo)?.[0];
    // Comentarios, entidades y marcas mal escritas: ahí todo es texto
    if (!nombre && !/^(\/|\?xpacket|\?xml\b)/.test(trozo)) { poner("", trozo); continue; }
    const fin = trozo.indexOf(">"), etiqueta = fin < 0 ? trozo : trozo.slice(0, fin);
    // Los valores van dentro de listas (rdf:Alt, rdf:li): el nombre que cuenta es el del campo que las lleva
    if (nombre && !partes(nombre).donde.includes(RDF)) campo = nombre;
    if (nombre) for (const [, atributo, a, b] of etiqueta.matchAll(/\s([\w:.-]+)=(?:"([^"]*)"|'([^']*)')/g)) poner(atributo, a ?? b);
    if (fin >= 0) poner(campo, trozo.slice(fin + 1));
  }
  if (xml.length > MAXIMO) salida.push({ sitio: "Metadatos del archivo", texto: "Son demasiado largos: hay una parte sin mirar." });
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

export const soloLetras = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
/** ¿Se lee ese dato también en la hoja? Con menos de cuatro letras puede coincidir por casualidad. */
export function saleEn(dato: string, hojaEnLetras: string): boolean {
  const d = soloLetras(dato);
  return d.length >= 4 && hojaEnLetras.includes(d);
}

export interface Dato {
  /** Lo que se enseña: el trozo que lleva la orden, o el principio. */
  texto: string; ordenes: string[];
  /** Letras que se quedan fuera de `texto`. */
  faltan: number;
  enLaHoja: boolean; invisibles: Invisibles;
}
/** Juzga un dato de cualquier largo. Se mira entero: lo que no cabe enseñar también cuenta. */
export function mirar(largo: string, hojaEnLetras: string): Dato {
  const entero = largo.trim(), t = entero.slice(0, MAXIMO);
  let texto = t.slice(0, VENTANA), ordenes: string[] = [];
  for (let i = 0; !ordenes.length && (i === 0 || i + SOLAPE < t.length); i += VENTANA - SOLAPE) {
    ordenes = buscarOrdenes(t.slice(i, i + VENTANA));
    if (ordenes.length) texto = t.slice(i, i + VENTANA);
  }
  return { texto, ordenes, faltan: entero.length - texto.length, enLaHoja: entero.length <= MAXIMO && saleEn(entero, hojaEnLetras), invisibles: caracteresInvisibles(t) };
}
