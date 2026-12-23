import * as pdfjs from "pdfjs-dist";
import type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist";
import { interpretar, type Fuente, type Lista, type Trozo } from "./interpretar";
import { comparar, repartir, type Caja, type Pixeles } from "./visible";
import { leer, montar, invisiblesEn, type Fragmento, type Hallazgo } from "./clasificar";
import { buscarOrdenes } from "./ordenes";
import { caracteresInvisibles } from "./unicode";

export const MAX_PAGINAS = 60;
const MAX_TANDAS = 8, LADO_MAXIMO = 2400;

export interface Pagina { numero: number; ancho: number; alto: number; imagen: Blob; fragmentos: Fragmento[]; hallazgos: Hallazgo[]; ordenesVisibles: string[] }
export interface Extra { sitio: string; texto: string; ordenes: string[] }
export interface Informe {
  nombre: string; paginasTotales: number; paginas: Pagina[]; extras: Extra[];
  caracteres: { total: number; mensaje: string };
}

// Mientras se dibuja, las órdenes de esta lista no pintan pero sí avanzan el cursor de texto. Saltárselas movería las letras que van detrás.
let callar: Set<number> | null = null, opActual = -1;
let preparado = false;
function preparar() {
  if (preparado) return;
  preparado = true;
  const p = CanvasRenderingContext2D.prototype as unknown as Record<string, (...a: unknown[]) => unknown>;
  for (const n of ["fillText", "strokeText", "fill", "stroke", "drawImage", "fillRect"]) {
    const original = p[n];
    p[n] = function (this: unknown, ...a: unknown[]) { if (!callar?.has(opActual)) return original.apply(this, a); };
  }
}

// Lo de arriba es de todos: los dibujos van de uno en uno aunque se abran dos archivos seguidos.
let cola: Promise<unknown> = Promise.resolve();
function dibujar(...a: Parameters<typeof dibujarYa>): ReturnType<typeof dibujarYa> {
  const r = cola.then(() => dibujarYa(...a));
  cola = r.catch(() => {});
  return r;
}

async function dibujarYa(pagina: PDFPageProxy, escala: number, mudas: Set<number> | null) {
  const viewport = pagina.getViewport({ scale: escala });
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height);
  const ctx = canvas.getContext("2d", { willReadFrequently: true, alpha: false })!;
  const visto: { lista?: Lista } = {};
  try {
    await pagina.render({
      canvas: null, canvasContext: ctx, viewport,
      operationsFilter: (i, l) => { visto.lista = l as unknown as Lista; opActual = i; callar = mudas; return true; },
    }).promise;
  } finally { callar = null; opActual = -1; }
  const pixeles: Pixeles = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return { canvas, viewport, pixeles, lista: visto.lista };
}

const encoger = (c: Caja): Caja => {
  const dx = Math.min(2, (c.x1 - c.x0) * 0.1), dy = (c.y1 - c.y0) * 0.15;
  return { x0: c.x0 + dx, y0: c.y0 + dy, x1: c.x1 - dx, y1: c.y1 - dy };
};

async function analizarPagina(doc: PDFDocumentProxy, numero: number): Promise<Pagina> {
  const pagina = await doc.getPage(numero), base = pagina.getViewport({ scale: 1 });
  const escala = Math.min(2, LADO_MAXIMO / Math.max(base.width, base.height));
  const con = await dibujar(pagina, escala, null);
  const { width: ancho, height: alto } = con.canvas;
  const capas = await doc.getOptionalContentConfig();
  const fuenteDe = (n: string): Fuente | null => { try { return pagina.commonObjs.get(n) as Fuente; } catch { return null; } };
  const trozos: Trozo[] = con.lista ? interpretar(con.lista, con.viewport.transform, fuenteDe, (p) => capas.isVisible(p)) : [];

  const conTexto = trozos.filter((t) => t.palabras.length), cajas = conTexto.map((t) => encoger(t.caja));
  const tanda = repartir(cajas).map((t) => Math.min(t, MAX_TANDAS - 1));
  const sin: Pixeles[] = [];
  for (let n = 0; conTexto.length && n <= tanda.reduce((a, b) => Math.max(a, b)); n++) {
    sin.push((await dibujar(pagina, escala, new Set(conTexto.filter((_, i) => tanda[i] === n).map((t) => t.op)))).pixeles);
  }
  const palabras = conTexto.flatMap((t, i) => t.palabras.map((p) => ({ t, texto: p.texto, caja: p.caja, dif: comparar(con.pixeles, sin[tanda[i]], encoger(p.caja)) })));
  const { fragmentos, hallazgos } = montar(palabras, trozos, numero, ancho, alto);
  const imagen = await new Promise<Blob>((si, no) => con.canvas.toBlob((b) => (b ? si(b) : no(new Error("No se ha podido dibujar la página"))), "image/webp", 0.9));
  pagina.cleanup();
  return { numero, ancho, alto, imagen, fragmentos, hallazgos, ordenesVisibles: buscarOrdenes(leer(fragmentos, (f) => f.estado === "visible")) };
}

async function buscarExtras(doc: PDFDocumentProxy, hasta: number): Promise<Extra[]> {
  const extras: Extra[] = [];
  const poner = (sitio: string, texto: unknown) => {
    if (typeof texto === "string" && texto.trim()) extras.push({ sitio, texto: texto.trim(), ordenes: buscarOrdenes(texto) });
  };
  const { info } = await doc.getMetadata().catch(() => ({ info: {} as Record<string, unknown> }));
  const i = info as Record<string, unknown>;
  poner("Título del archivo", i.Title); poner("Asunto", i.Subject); poner("Palabras clave", i.Keywords); poner("Autor", i.Author);
  for (const [k, v] of Object.entries((i.Custom as object) ?? {})) poner(`Propiedad «${k}»`, v);
  for (const [k] of (await doc.getAttachments().catch(() => null)) ?? []) poner("Archivo adjunto", String(k));
  for (let n = 1; n <= hasta; n++) {
    const pagina = await doc.getPage(n);
    for (const a of await pagina.getAnnotations().catch(() => [])) {
      if (a.subtype === "Popup") continue;
      poner(a.subtype === "Link" ? `Descripción de un enlace, página ${n}` : `Comentario, página ${n}`, a.contentsObj?.str);
      if (a.subtype === "Widget" && (a.hidden || a.annotationFlags & 2 || a.annotationFlags & 32)) poner(`Campo oculto de formulario, página ${n}`, [a.fieldValue].flat().join(" "));
    }
  }
  return extras;
}

export async function analizar(datos: ArrayBuffer, nombre: string, avance: (hechas: number, total: number) => void = () => {}, cancelado = () => false): Promise<Informe> {
  preparar();
  const raiz = new URL(import.meta.env.BASE_URL, document.baseURI).href;
  const tarea = pdfjs.getDocument({
    data: new Uint8Array(datos), disableWorkerRendering: true, verbosity: 0,
    cMapUrl: `${raiz}pdfjs/cmaps/`, cMapPacked: true, standardFontDataUrl: `${raiz}pdfjs/standard_fonts/`, wasmUrl: `${raiz}pdfjs/wasm/`, iccUrl: `${raiz}pdfjs/iccs/`,
  } as Parameters<typeof pdfjs.getDocument>[0]);
  try {
    const doc = await tarea.promise, total = Math.min(doc.numPages, MAX_PAGINAS), paginas: Pagina[] = [];
    for (let n = 1; n <= total; n++) { if (cancelado()) throw new Error("cancelado"); avance(n - 1, total); paginas.push(await analizarPagina(doc, n)); }
    avance(total, total);
    const extras = await buscarExtras(doc, total);
    const c = [...paginas.map((p) => invisiblesEn(p.fragmentos)), ...extras.map((e) => caracteresInvisibles(e.texto))];
    return { nombre, paginasTotales: doc.numPages, paginas, extras, caracteres: { total: c.reduce((s, x) => s + x.total, 0), mensaje: c.map((x) => x.mensaje).join("") } };
  } finally { await tarea.destroy(); }
}
