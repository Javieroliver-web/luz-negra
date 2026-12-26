import * as pdfjs from "pdfjs-dist";
import type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist";
import { interpretar, PdfComplejo, type Fuente, type Lista, type Trozo } from "./interpretar";
import { cambiaEn, comparar, repartir, SIN_TANDA, type Caja, type Pixeles } from "./visible";
import { DATO_LARGO, esFrase, mirar, saleEn, soloLetras, textoDeAdjunto, textosDeXmp } from "./datos";
import { dudosa, invisiblesEn, leer, montar, partir, textoLimpio, type Fragmento, type Hallazgo } from "./clasificar";
import { buscarOrdenes } from "./ordenes";
import type { Invisibles } from "./unicode";

export const MAX_PAGINAS = 60;
const MAX_TANDAS = 24, MAX_VUELTAS = 12, LADO_MAXIMO = 2400, SEGUNDOS_POR_PAGINA = 20, MAX_ADJUNTOS = 20, SEGUNDOS_POR_ADJUNTO = 5;

export interface Pagina { numero: number; ancho: number; alto: number; imagen: Blob; fragmentos: Fragmento[]; hallazgos: Hallazgo[]; ordenesVisibles: string[] }
export interface Extra {
  sitio: string; texto: string; ordenes: string[];
  /** Letras que no caben en `texto`. */
  faltan?: number;
  /** Es un dato que lleva casi cualquier archivo, como el título o el autor. */
  corriente?: boolean;
  /** También se lee en la hoja. */
  enLaHoja?: boolean;
}
export interface Informe {
  paginasTotales: number; paginas: Pagina[]; extras: Extra[];
  /** Páginas que no se han podido comprobar: tardan demasiado o están mal hechas. */
  fallidas: number[];
  caracteres: { total: number; mensaje: string };
}

// Mientras se dibuja, las órdenes que diga `callar` no pintan pero sí avanzan el cursor de texto.
// Saltárselas del todo movería las letras que van detrás en la misma línea.
let callar: ((op: number) => boolean) | null = null, opActual = -1, preparado = false;
function preparar() {
  if (preparado) return;
  preparado = true;
  const p = CanvasRenderingContext2D.prototype as unknown as Record<string, (...a: unknown[]) => unknown>;
  for (const n of ["fillText", "strokeText", "fill", "stroke", "drawImage", "fillRect"]) {
    const original = p[n];
    p[n] = function (this: unknown, ...a: unknown[]) { if (!callar?.(opActual)) return original.apply(this, a); };
  }
}

async function dibujarYa(pagina: PDFPageProxy, escala: number, mudas: typeof callar, senal: AbortSignal) {
  senal.throwIfAborted();
  const viewport = pagina.getViewport({ scale: escala }), canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.ceil(viewport.width));
  canvas.height = Math.max(1, Math.ceil(viewport.height));
  const ctx = canvas.getContext("2d", { willReadFrequently: true, alpha: false })!, visto: { lista?: Lista } = {};
  const tarea = pagina.render({
    canvas: null, canvasContext: ctx, viewport,
    operationsFilter: (i, l) => { visto.lista = l as unknown as Lista; opActual = i; callar = mudas; return true; },
  });
  const parar = () => tarea.cancel();
  senal.addEventListener("abort", parar);
  try { await tarea.promise; } finally { senal.removeEventListener("abort", parar); callar = null; opActual = -1; }
  const pixeles: Pixeles = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return { canvas, viewport, pixeles, lista: visto.lista };
}
// `callar` es de todos: los dibujos van de uno en uno aunque se abran dos archivos seguidos.
let cola: Promise<unknown> = Promise.resolve();
function dibujar(...a: Parameters<typeof dibujarYa>): ReturnType<typeof dibujarYa> {
  const r = cola.then(() => dibujarYa(...a));
  cola = r.catch(() => {});
  return r;
}

/** Los bordes de la caja se dejan fuera: ahí asoman las letras de las líneas de al lado. */
const encoger = (c: Caja): Caja => {
  const dx = Math.min(2, (c.x1 - c.x0) * 0.1), dy = (c.y1 - c.y0) * 0.15;
  return { x0: c.x0 + dx, y0: c.y0 + dy, x1: c.x1 - dx, y1: c.y1 - dy };
};
/** Donde caería el dibujo de un signo que cuelga de su línea: las raíces y llaves grandes de LaTeX miden hasta tres letras. */
const alrededor = (c: Caja, girado: boolean): Caja => {
  const h = girado ? c.x1 - c.x0 : c.y1 - c.y0;
  return girado ? { x0: c.x0 - h * 3.2, y0: c.y0 - h, x1: c.x1 + h * 3.2, y1: c.y1 + h } : { x0: c.x0 - h, y0: c.y0 - h, x1: c.x1 + h, y1: c.y1 + h * 3.2 };
};
const agrandar = (c: Caja): Caja => { const m = Math.max(2, Math.min(c.x1 - c.x0, c.y1 - c.y0) * 0.15); return { x0: c.x0 - m, y0: c.y0 - m, x1: c.x1 + m, y1: c.y1 + m }; };
const respirar = () => new Promise((r) => setTimeout(r));

async function analizarPagina(doc: PDFDocumentProxy, numero: number, senal: AbortSignal): Promise<Pagina> {
  const pagina = await doc.getPage(numero), base = pagina.getViewport({ scale: 1 });
  const escala = Math.min(2, LADO_MAXIMO / Math.max(base.width, base.height));
  const con = await dibujar(pagina, escala, null, senal);
  const { width: ancho, height: alto } = con.canvas;
  const capas = await doc.getOptionalContentConfig();
  const fuenteDe = (n: string): Fuente | null => { try { return pagina.commonObjs.get(n) as Fuente; } catch { return null; } };
  const dibujo = con.lista ? interpretar(con.lista, con.viewport.transform, fuenteDe, (p) => capas.isVisible(p), pagina.userUnit) : { trozos: [], imagenes: [] };

  const conTexto = dibujo.trozos.filter((t) => t.palabras.length);
  // Los signos sin letras no se juzgan: van los últimos en el reparto para que no le quiten el sitio a una frase
  const conLetras = (t: Trozo) => /[\p{L}\p{N}]/u.test(t.texto), juzgados = [...conTexto.filter(conLetras), ...conTexto.filter((t) => !conLetras(t))];
  const tandas = new Map<Trozo, number>(), reparto = repartir(juzgados.map((t) => ({ texto: t.texto, caja: encoger(t.caja) })), MAX_TANDAS);
  juzgados.forEach((t, i) => tandas.set(t, reparto[i]));
  const dibujarSin = async (suyos: Trozo[]) => {
    const ops = new Set(suyos.map((t) => t.op)), moldes = suyos.filter((t) => t.hasta > t.op);
    return (await dibujar(pagina, escala, (op) => ops.has(op) || moldes.some((t) => op >= t.op && op < t.hasta), senal)).pixeles;
  };
  const sin: Pixeles[] = [], cuantas = reparto.reduce((a, b) => Math.max(a, b), SIN_TANDA) + 1;
  for (let n = 0; n < cuantas; n++) sin.push(await dibujarSin(juzgados.filter((_, i) => reparto[i] === n)));
  await respirar();
  const palabras = conTexto.flatMap((t) => {
    const tanda = tandas.get(t)!, medir = (letras: Caja[]) => comparar(con.pixeles, sin[tanda], letras.map(encoger), t.girado);
    const suyas = t.palabras.flatMap((p) => partir({ t, p, dif: tanda === SIN_TANDA ? undefined : medir(p.letras) }, medir));
    t.palabras = suyas.map((m) => m.p);
    return suyas;
  });
  // Los trocitos que no se ven en su sitio se quitan otra vez, lejos unos de otros, por si se dibujan un poco más allá
  const dudas = palabras.filter(dudosa), zonas = dudas.map(({ t, p }) => alrededor(p.caja, t.girado)), vueltas = repartir(dudas.map(({ p }, i) => ({ texto: p.texto, caja: zonas[i] })), MAX_VUELTAS);
  for (let n = Math.max(SIN_TANDA, ...vueltas); n > SIN_TANDA; n--) {
    const pixeles = await dibujarSin(dudas.filter((_, i) => vueltas[i] === n).map((m) => m.t));
    dudas.forEach((m, i) => {
      if (vueltas[i] !== n) return;
      const { x0, y0, x1, y1 } = m.p.caja;
      if (cambiaEn(con.pixeles, pixeles, zonas[i], m.t.palabras.map((p) => agrandar(p.caja)), Math.max(4, (x1 - x0) * (y1 - y0) * 0.01))) m.dif!.desplazada = true;
    });
  }
  const { fragmentos, hallazgos } = montar(palabras, dibujo, numero, ancho, alto);
  const imagen = await new Promise<Blob>((si, no) => con.canvas.toBlob((b) => (b ? si(b) : no(new Error("No se ha podido dibujar la página"))), "image/webp", 0.9));
  pagina.cleanup();
  return { numero, ancho, alto, imagen, fragmentos, hallazgos, ordenesVisibles: buscarOrdenes(leer(fragmentos, (f) => f.estado === "visible")) };
}

type Marcador = { title: string; items: Marcador[] };
type Nodo = { alt?: string; children?: Nodo[] };

/** Propiedades que apuntan solas LaTeX, Word, InDesign… */
const DE_PROGRAMAS = /^(PTEX|GTS_|ICNApp|MSIP_|ContentTypeId$|SourceModified$|rgid$)/;

async function buscarExtras(doc: PDFDocumentProxy, paginas: Pagina[], senal: AbortSignal): Promise<{ extras: Extra[]; invisibles: Invisibles[] }> {
  const extras: Extra[] = [], invisibles: Invisibles[] = [], puestos = new Set<string>(), hoja = soloLetras(paginas.map((p) => textoLimpio(p.fragmentos)).join("\n"));
  /** `corriente`: es normal que un archivo lo lleve. Si `siempre` es falso, solo se enseña cuando parece una orden o lleva un mensaje invisible. */
  const poner = (sitio: string, largo: unknown, { siempre = true, corriente = false } = {}) => {
    const entero = typeof largo === "string" ? largo.trim() : "";
    if (!entero || puestos.has(siempre ? sitio + entero : entero)) return;
    const { invisibles: raros, ...dato } = mirar(entero, hoja);
    if (!siempre && !dato.ordenes.length && !raros.mensaje) return;
    if (!puestos.has(entero)) invisibles.push(raros);
    puestos.add(entero).add(sitio + entero);
    extras.push({ sitio, ...dato, corriente: corriente && entero.length <= DATO_LARGO });
  };
  const { info, metadata } = await doc.getMetadata().catch(() => ({ info: {}, metadata: null }));
  const i = info as Record<string, unknown>;
  poner("Título del archivo", i.Title, { corriente: true });
  poner("Asunto", i.Subject);
  poner("Palabras clave", i.Keywords);
  poner("Autor", i.Author, { corriente: true });
  for (const k of ["Creator", "Producer"]) poner("Programa que creó el archivo", i[k], { siempre: String(i[k] ?? "").length > DATO_LARGO });
  for (const [k, v] of (i.Custom as Map<string, unknown> | undefined) ?? []) {
    // El valor puede ser un número, un sí/no o un «nombre» del PDF, y la orden puede ir en el nombre de la propiedad
    const valor = String((v as { name?: string } | null)?.name ?? v ?? ""), deTexto = esFrase(k) || mirar(k, hoja).ordenes.length > 0;
    poner(`Propiedad «${deTexto ? "sin nombre" : k}»`, deTexto ? `${k}: ${valor}` : valor, { siempre: deTexto || !DE_PROGRAMAS.test(k) || valor.length > DATO_LARGO, corriente: !deTexto && (k === "Company" || !esFrase(valor)) });
  }
  // Los metadatos XMP suelen repetir los de arriba: solo se enseña lo que aportan
  const xmp = textosDeXmp(String(metadata?.getRaw() ?? "")), dichos = soloLetras(extras.map((e) => e.texto).join("\n"));
  for (const { sitio, texto } of xmp) {
    if (sitio && !saleEn(texto, dichos)) poner(sitio, texto, { corriente: sitio === "Título del archivo" || sitio === "Autor" });
    else poner("Metadatos XMP", texto, { siempre: false });
  }
  // Una orden partida entre varios campos
  const junto = mirar(xmp.map((x) => x.texto).join(" "), hoja);
  if (junto.ordenes.length && !extras.some((e) => e.ordenes.length)) extras.push({ sitio: "Metadatos XMP", ...junto });
  const marcadores = (l: Marcador[] | null, nivel = 0): void => l?.forEach((m) => { poner("Marcador del índice", m.title, { siempre: false }); if (nivel < 8) marcadores(m.items, nivel + 1); });
  marcadores((await doc.getOutline().catch(() => null)) as Marcador[] | null);
  const adjuntos = new Map<string, { filename: string; description?: string }>((await doc.getAttachments().catch(() => null)) ?? []);
  for (const { numero: n } of paginas) {
    senal.throwIfAborted();
    const pagina = await doc.getPage(n);
    for (const a of await pagina.getAnnotations().catch(() => [])) {
      if (a.subtype === "Popup") continue;
      if (a.fileId && a.file) adjuntos.set(a.fileId, a.file);
      const enlace = a.subtype === "Link";
      poner(enlace ? `Descripción de un enlace, página ${n}` : `Comentario, página ${n}`, a.contentsObj?.str, { corriente: enlace });
      // 2 = oculto, 32 = no se ve en pantalla. Los demás campos ya salen dibujados; su valor solo interesa si lleva una orden
      if (a.subtype === "Widget") {
        poner(`Campo de formulario, página ${n}`, [a.fieldValue].flat().join(" "), { siempre: !!(a.annotationFlags & 34) });
        poner(`Ayuda de un campo, página ${n}`, a.alternativeText, { siempre: false });
      }
    }
    const nodos: Nodo[] = [((await pagina.getStructTree().catch(() => null)) ?? {}) as Nodo];
    for (let nodo = nodos.pop(); nodo; nodo = nodos.pop()) {
      poner(`Texto alternativo, página ${n}`, nodo.alt, { siempre: (nodo.alt?.length ?? 0) > 3, corriente: true });
      for (const hijo of nodo.children?.toReversed() ?? []) nodos.push(hijo);
    }
  }
  // Los adjuntos van al final: uno hecho para atascar no se lleva por delante lo demás
  for (const [id, { filename, description }] of [...adjuntos].slice(0, MAX_ADJUNTOS)) {
    const datos = await conTope(doc.getAttachmentContent(id), senal).catch(() => null), texto = datos && textoDeAdjunto(datos as unknown as Uint8Array);
    poner("Archivo adjunto", texto === null ? `${filename} (no se ha podido mirar por dentro)` : filename);
    poner(`Descripción del adjunto «${filename}»`, description);
    poner(`Contenido del adjunto «${filename}»`, texto);
  }
  if (adjuntos.size > MAX_ADJUNTOS) poner("Archivos adjuntos", `Hay ${adjuntos.size - MAX_ADJUNTOS} más sin mirar`);
  return { extras, invisibles };
}
/** Lo que tarda demasiado se deja sin mirar. */
const conTope = <T>(p: Promise<T>, senal: AbortSignal) => new Promise<T>((si, no) => {
  const reloj = setTimeout(() => no(new PdfComplejo("tarda demasiado")), SEGUNDOS_POR_ADJUNTO * 1000);
  senal.addEventListener("abort", () => no(senal.reason), { once: true });
  p.then(si, no).finally(() => clearTimeout(reloj));
});

/** Analiza un PDF. Si se aborta `senal`, para donde esté y lanza el error de cancelación. */
export async function analizar(datos: ArrayBuffer, avance: (hechas: number, total: number) => void = () => {}, senal = new AbortController().signal, segundos = SEGUNDOS_POR_PAGINA): Promise<Informe> {
  preparar();
  const raiz = new URL(import.meta.env.BASE_URL, document.baseURI).href;
  const tarea = pdfjs.getDocument({
    data: new Uint8Array(datos), disableWorkerRendering: true, verbosity: 0,
    cMapUrl: `${raiz}pdfjs/cmaps/`, cMapPacked: true, standardFontDataUrl: `${raiz}pdfjs/standard_fonts/`, wasmUrl: `${raiz}pdfjs/wasm/`, iccUrl: `${raiz}pdfjs/iccs/`,
  } as Parameters<typeof pdfjs.getDocument>[0]);
  const soltar = () => void tarea.destroy();
  senal.addEventListener("abort", soltar);
  try {
    const doc = await tarea.promise, total = Math.min(doc.numPages, MAX_PAGINAS), paginas: Pagina[] = [], fallidas: number[] = [];
    for (let n = 1; n <= total; n++) {
      senal.throwIfAborted();
      avance(n - 1, total);
      const tope = new AbortController(), reloj = setTimeout(() => tope.abort(new PdfComplejo("tarda demasiado")), segundos * 1000);
      try {
        paginas.push(await analizarPagina(doc, n, AbortSignal.any([senal, tope.signal])));
      } catch (e) {
        senal.throwIfAborted();
        fallidas.push(n);
        console.warn(`Página ${n} sin comprobar:`, (e as Error).message);
        // Una página que se atasca deja ocupado el lector: con dos, no se insiste
        if (tope.signal.aborted && fallidas.length > 1) { for (let m = n + 1; m <= total; m++) fallidas.push(m); break; }
      } finally { clearTimeout(reloj); }
    }
    const { extras, invisibles } = fallidas.length === total ? { extras: [], invisibles: [] } : await buscarExtras(doc, paginas, senal);
    const c = [...paginas.map((p) => invisiblesEn(p.fragmentos)), ...invisibles];
    return { paginasTotales: doc.numPages, paginas, extras, fallidas, caracteres: { total: c.reduce((s, x) => s + x.total, 0), mensaje: c.map((x) => x.mensaje).join("") } };
  } finally {
    senal.removeEventListener("abort", soltar);
    void tarea.destroy();
  }
}
