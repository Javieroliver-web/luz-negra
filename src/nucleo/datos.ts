import { buscarOrdenes } from "./ordenes";
import { caracteresInvisibles, type Invisibles } from "./unicode";

const RDF = "http://www.w3.org/1999/02/22-rdf-syntax-ns#", DC = "http://purl.org/dc/elements/1.1/", PDF = "http://ns.adobe.com/pdf/1.3/", XAP = "http://ns.adobe.com/xap/1.0/";
/** Los datos del archivo que escribe una persona. Cuenta el espacio de nombres: el nombre corto (`dc:`) lo elige quien hace el archivo. */
const CAMPOS = new Map([
  [`${DC}title`, "Título del archivo"], [`${DC}creator`, "Autor"], [`${DC}description`, "Descripción del archivo"], [`${DC}subject`, "Palabras clave"], [`${PDF}keywords`, "Palabras clave"],
]);
/** Los que rellenan los programas (cuál es, historial, fuentes, colores): solo interesan si llevan una orden o son larguísimos. */
const DE_PROGRAMAS = /^(adobe:ns:meta\/xmptk|http:\/\/ns\.adobe\.com\/(pdf\/1\.3\/producer|xap\/1\.0\/(creatortool|(stype|g|t)\/.*)|photoshop\/1\.0\/(iccprofile|colormode))|http:\/\/www\.aiim\.org\/pdfa\/ns\/.*)$/i;
const MAXIMO = 300_000, VENTANA = 2_000, SOLAPE = 400;
/** Un título, un texto alternativo o el nombre de un programa más largo que esto ya no es corriente. */
export const DATO_LARGO = 300;
const ENTIDADES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const letraDe = (n: number) => (n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : "");
const sinEntidades = (t: string) => t.replace(/&(?:#x([\da-f]{1,6})|#(\d{1,7})|(amp|lt|gt|quot|apos));/gi, (_, h, d, n) => (n ? ENTIDADES[n.toLowerCase()] : letraDe(parseInt(h ?? d, h ? 16 : 10))));
const palabras = (t: string, corte: RegExp) => t.split(corte).filter((p) => p.length <= 30 && /\p{L}{2}/u.test(p)).length;
/** Tres palabras o más, aunque las separe algo que no se dibuja; cuatro si van unidas por guiones; o un idioma que no usa espacios. Un identificador o una miniatura en base64 no lo son. */
export const esFrase = (t: string) => palabras(t, /[\s\p{Cf}\u115f\u1160\u2800\u3164\uffa0]+/u) >= 3
  || (/^[\p{L}\s_.,;·-]+$/u.test(t) && palabras(t, /[^\p{L}]+/u) >= 4) || /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]{6}/u.test(t);

type Texto = { sitio?: string; texto: string };
/**
 * Todo lo que hay escrito en unos metadatos XMP. `sitio` falta en lo que no es para leer: fechas, identificadores, programas.
 * No usa el lector de XML del navegador a propósito: ante un XML mal hecho se rinde, y un programa que lea el texto a lo bruto no.
 */
export function textosDeXmp(xml: string): Texto[] {
  const x = xml.slice(0, MAXIMO).replaceAll("\0", "").replaceAll("<![CDATA[", "").replaceAll("]]>", "");
  // Un comentario puede partir una frase en dos: se lee como si no estuviera, y lo que dice, aparte
  const trozos: string[] = [], comentarios: Texto[] = [];
  let desde = 0;
  for (let abre = x.indexOf("<!--"); abre >= 0; abre = x.indexOf("<!--", desde)) {
    const cierra = x.indexOf("-->", abre + 4);
    if (cierra < 0) break;
    trozos.push(x.slice(desde, abre));
    const texto = sinEntidades(x.slice(abre + 4, cierra)).trim();
    if (texto) comentarios.push(esFrase(texto) ? { sitio: "Metadatos del archivo", texto } : { texto });
    desde = cierra + 3;
  }
  trozos.push(x.slice(desde));
  const salida = [...leerXmp(trozos.join("")), ...comentarios];
  // Y también con las palabras separadas, por si es el comentario el que hace de espacio
  if (trozos.length > 1) salida.push(...leerXmp(trozos.join(" ")).map(({ texto }) => ({ texto })));
  if (xml.length > MAXIMO) salida.push({ sitio: "Metadatos del archivo", texto: "Son demasiado largos: hay una parte sin mirar." });
  return salida;
}

function leerXmp(x: string): Texto[] {
  const salida: Texto[] = [];
  // Un nombre corto puede apuntar a más de un sitio según dónde se use: valen todos
  const espacios = new Map([["rdf", [RDF]], ["dc", [DC]], ["pdf", [PDF]], ["xmp", [XAP]], ["x", ["adobe:ns:meta/"]]]);
  for (const [, corto = "", a, b] of x.matchAll(/\sxmlns(?::([\p{L}\p{N}_.-]+))?\s*=\s*(?:"([^"]*)"|'([^']*)')/gu)) espacios.set(corto, [...new Set([...(espacios.get(corto) ?? []), a ?? b])]);
  const partes = (nombre: string) => { const i = nombre.indexOf(":"); return { local: nombre.slice(i + 1), donde: espacios.get(nombre.slice(0, Math.max(i, 0))) ?? [] }; };
  const clavesDe = (campo: string) => { const { local, donde } = partes(campo); return donde.map((d) => d + local.toLowerCase()); };
  const poner = (campo: string, crudo: string) => {
    const texto = sinEntidades(crudo).trim();
    if (!texto) return;
    const { local } = partes(campo), claves = clavesDe(campo);
    let sitio = claves.map((c) => CAMPOS.get(c)).find(Boolean);
    if (!sitio && esFrase(texto) && (texto.length > DATO_LARGO || !claves.some((c) => DE_PROGRAMAS.test(c)))) sitio = `Metadatos del archivo${local ? `, campo «${local}»` : ""}`;
    salida.push(sitio ? { sitio, texto } : { texto });
  };
  let campo = "", dentro: string[] = [];
  // Una frase puede ir en una lista, con una palabra por elemento. En los campos conocidos cada elemento es una cosa: una palabra clave, un autor
  const soltar = () => {
    if (clavesDe(campo).some((c) => CAMPOS.has(c))) for (const t of dentro) poner(campo, t);
    else poner(campo, dentro.map((t) => t.trim()).filter(Boolean).join(" "));
    dentro = [];
  };
  for (const trozo of x.split("<")) {
    const [marca = "", tipo = "", nombre = ""] = /^([/?]?)([\p{L}_][\p{L}\p{N}_:.-]*)/u.exec(trozo) ?? [];
    // Entidades y marcas mal escritas: ahí todo es texto
    if (!nombre) { dentro.push(trozo); continue; }
    // Los valores van dentro de listas (rdf:Alt, rdf:li): el nombre que cuenta es el del campo que las lleva
    if (tipo !== "?" && !partes(nombre).donde.includes(RDF)) { soltar(); campo = tipo ? "" : nombre; }
    const fin = trozo.indexOf(">"), etiqueta = trozo.slice(marca.length, fin < 0 ? undefined : fin);
    // Lo que no es un atributo bien escrito también se lee
    const resto = etiqueta.replace(/\s([\p{L}\p{N}_:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/gu, (_, atributo, a, b) => { poner(atributo, a ?? b); return " "; }).trimEnd();
    poner("", /[/?]$/.test(resto) ? resto.slice(0, -1) : resto);
    if (fin >= 0) dentro.push(trozo.slice(fin + 1));
  }
  soltar();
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
