import { OPS } from "./ops";
import type { Caja } from "./visible";

type Matriz = [number, number, number, number, number, number];
export interface Glifo { unicode: string; width: number; isSpace?: boolean; vmetric?: number[] | null }
export interface Fuente { fontMatrix?: number[]; vertical?: boolean; isType3Font?: boolean; ascent?: number; descent?: number; bbox?: number[] | null }
export interface Lista { fnArray: ArrayLike<number>; argsArray: ArrayLike<any> }
/** Una palabra, o un trozo si es muy larga. `letras`: el sitio de cada letra o cifra, sin contar los signos. `pegada`: sigue a la anterior sin espacio. */
export interface Palabra {
  texto: string; caja: Caja; letras: Caja[]; pegada: boolean;
  /** Todo lo que se dibuja, signo a signo, para poder separar lo que se ve de lo que no dentro de la misma palabra. */
  glifos?: [texto: string, caja: Caja][];
}
/** Un texto tal como lo escribe el PDF: una sola orden de «pinta estas letras». */
export interface Trozo {
  op: number; texto: string; palabras: Palabra[]; caja: Caja;
  /** Última orden de dibujo que hay que callar para quitar el texto: más allá de `op` solo si el texto sirve de molde a lo que se pinta después. */
  hasta: number;
  /** Medida real de la letra en puntos, con todas las escalas aplicadas: la menor entre el alto y el ancho. */
  tam: number;
  color: string; modo: number; alfa: number; capaApagada: boolean; anotacion: boolean;
  /** Punto de la línea base donde empieza, para saber cuándo cambia de línea. */
  base: [number, number];
  /** La línea va de arriba abajo. */
  girado: boolean;
}
export interface Dibujo { trozos: Trozo[]; imagenes: Caja[] }
export class PdfComplejo extends Error {}
const MAX_ORDENES = 1_500_000, MAX_LETRAS_JUNTAS = 10;
const SIN_ESPACIOS = /[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff]/;

const mul = (m: Matriz, n: ArrayLike<number>): Matriz => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
];
const punto = (m: Matriz, x: number, y: number): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const caja = (m: Matriz, x0: number, y0: number, x1: number, y1: number): Caja => {
  const p = [punto(m, x0, y0), punto(m, x1, y0), punto(m, x0, y1), punto(m, x1, y1)];
  const X = p.map((q) => q[0]), Y = p.map((q) => q[1]);
  const c = { x0: Math.min(...X), y0: Math.min(...Y), x1: Math.max(...X), y1: Math.max(...Y) };
  // Con medidas disparatadas la letra no cae en la hoja: se le da un sitio fuera en vez de arrastrar infinitos
  return Object.values(c).every((v) => Math.abs(v) < 1e7) ? c : { x0: -20, y0: -20, x1: -10, y1: -10 };
};
export const unir = (a: Caja, b: Caja): Caja => ({ x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) });

const inicial = (ctm: Matriz) => ({
  ctm, tm: [1, 0, 0, 1, 0, 0] as Matriz, x: 0, y: 0, lx: 0, ly: 0, fuente: null as Fuente | null, tam: 0, sentido: 1, cs: 0, ws: 0, h: 1,
  interlinea: 0, subida: 0, modo: 0, color: "#000000", alfa: 1,
});

/**
 * Recorre las órdenes de dibujo y devuelve todos los textos con su sitio y su aspecto, incluidos los que nunca se ven.
 * `vista` pasa de las unidades del PDF a píxeles; el tamaño se devuelve en puntos.
 */
export function interpretar(lista: Lista, vista: number[], fuenteDe: (nombre: string) => Fuente | null, capaVisible: (props: any) => boolean, unidad = 1): Dibujo {
  if (lista.fnArray.length > MAX_ORDENES) throw new PdfComplejo("demasiadas órdenes de dibujo");
  const v = vista as Matriz, escala = Math.sqrt(Math.abs(v[0] * v[3] - v[1] * v[2])) || 1;
  let s = inicial(v), anotacion = false;
  const pila: (typeof s)[] = [], capas: boolean[] = [], salida: Trozo[] = [], imagenes: Caja[] = [], moldes: { nivel: number; t: Trozo }[] = [];
  const guardar = () => pila.push({ ...s });
  const restaurar = (i: number) => {
    s = pila.pop() ?? s;
    while (moldes.length && moldes.at(-1)!.nivel > pila.length) moldes.pop()!.t.hasta = i;
  };
  const mover = (x: number, y: number) => { s.x = s.lx += x; s.y = s.ly += y; };
  const ponerFuente = (nombre: string, tam: number) => { s.fuente = fuenteDe(nombre); s.tam = Math.abs(tam); s.sentido = tam < 0 ? -1 : 1; };

  for (let i = 0; i < lista.fnArray.length; i++) {
    const a = lista.argsArray[i];
    switch (lista.fnArray[i]) {
      case OPS.save: guardar(); break;
      case OPS.restore: restaurar(i); break;
      case OPS.transform: s.ctm = mul(s.ctm, a); break;
      case OPS.paintFormXObjectBegin: guardar(); if (a[0]) s.ctm = mul(s.ctm, a[0]); break;
      case OPS.beginGroup: guardar(); break; // su matriz la aplica el paintFormXObjectBegin que viene detrás
      case OPS.paintFormXObjectEnd: case OPS.endGroup: restaurar(i); break;
      case OPS.beginAnnotation:
        guardar(); s = inicial(v); anotacion = true;
        if (a[2]) s.ctm = mul(s.ctm, a[2]);
        if (a[3]) s.ctm = mul(s.ctm, a[3]);
        break;
      case OPS.endAnnotation: restaurar(i); anotacion = false; break;
      case OPS.beginText: s.tm = [1, 0, 0, 1, 0, 0]; s.x = s.y = s.lx = s.ly = 0; break;
      case OPS.setTextMatrix: s.tm = Array.from(a[0] as ArrayLike<number>) as Matriz; s.x = s.y = s.lx = s.ly = 0; break;
      case OPS.moveText: mover(a[0], a[1]); break;
      case OPS.setLeading: s.interlinea = -a[0]; break;
      case OPS.setLeadingMoveText: s.interlinea = a[1]; mover(a[0], a[1]); break;
      case OPS.nextLine: mover(0, s.interlinea); break;
      case OPS.setCharSpacing: s.cs = a[0]; break;
      case OPS.setWordSpacing: s.ws = a[0]; break;
      case OPS.setHScale: s.h = a[0] / 100; break;
      case OPS.setTextRise: s.subida = a[0]; break;
      case OPS.setFont: ponerFuente(a[0], a[1]); break;
      case OPS.setTextRenderingMode: s.modo = a[0]; break;
      case OPS.setFillRGBColor: s.color = String(a[0]); break;
      case OPS.setFillColorN: s.color = "trama"; break;
      case OPS.setFillTransparent: s.color = "transparent"; break;
      case OPS.setGState:
        for (const [clave, valor] of a[0]) {
          if (clave === "ca") s.alfa = valor;
          else if (clave === "Font") ponerFuente(valor[0], valor[1]);
        }
        break;
      case OPS.beginMarkedContent: capas.push(true); break;
      case OPS.beginMarkedContentProps: capas.push(a[0] !== "OC" || capaVisible(a[1])); break;
      case OPS.endMarkedContent: capas.pop(); break;
      case OPS.showText: mostrar(a[0], i); break;
      case OPS.paintImageXObject: case OPS.paintInlineImageXObject: case OPS.paintImageMaskXObject: imagenes.push(caja(s.ctm, 0, 0, 1, 1)); break;
    }
  }
  for (const m of moldes) m.t.hasta = lista.fnArray.length;
  return { trozos: salida, imagenes };

  function mostrar(glifos: (Glifo | number | null)[], op: number) {
    const f = s.fuente;
    if (!f) return;
    const fm = f.fontMatrix ?? [0.001, 0, 0, 0.001, 0, 0], ancho = s.tam * Math.abs(fm[0] || 0.001), vertical = !!f.vertical;
    const m = mul(mul(mul(s.ctm, s.tm), [1, 0, 0, 1, s.x, s.y + s.subida]), [s.h * s.sentido, 0, 0, s.sentido, 0, 0]);
    // Alto de la letra: las fuentes Type 3 traen sus propias unidades
    let sube = Math.min(1.1, Math.max(0.6, f.ascent || 0.8)) * s.tam, baja = Math.max(-0.4, Math.min(-0.05, f.descent || -0.2)) * s.tam;
    if (f.isType3Font) {
      const b = f.bbox, alto = b && b[3] > b[1] ? [b[1], b[3]] : [0, Math.max(0, ...glifos.map((g) => (g && typeof g === "object" ? g.width * 1.3 : 0)))];
      const k = s.tam * Math.abs(fm[3] || 0.001); baja = alto[0] * k; sube = alto[1] * k;
    }
    const palabras: Palabra[] = [];
    let x = 0, texto = "", actual: Palabra | null = null;
    let pegada = false;
    const cortar = () => { if (actual) palabras.push(actual.letras.length ? actual : { ...actual, letras: [actual.caja] }); actual = null; pegada = false; };
    const espacio = () => { cortar(); if (texto && !/\s$/.test(texto)) texto += " "; };
    for (const g of glifos) {
      if (g === null) continue;
      if (typeof g === "number") {
        const d = ((vertical ? 1 : -1) * g * s.tam) / 1000;
        x += d;
        if (d > 0.2 * s.tam && s.tam && !vertical) espacio();
        continue;
      }
      const sep = (g.isSpace ? s.ws : 0) + s.cs;
      const w = vertical ? (g.vmetric ? -g.vmetric[0] : -1000) * ancho : g.width * ancho;
      const u = g.unicode ?? "";
      if (/^\s*$/.test(u) && u !== "") espacio();
      else if (u) {
        const c = vertical ? caja(m, -s.tam / 2, -x, s.tam / 2, -(x + Math.abs(w))) : caja(m, x, baja, x + (w || 0.1 * s.tam), sube);
        texto += u;
        const previa: Palabra | null = actual, esLetra = /[\p{L}\p{N}]/u.test(u);
        if (previa && (previa.texto.length >= MAX_LETRAS_JUNTAS || SIN_ESPACIOS.test(u))) { cortar(); pegada = true; }
        const sigue = actual as Palabra | null;
        if (sigue) { sigue.texto += u; sigue.caja = unir(sigue.caja, c); sigue.glifos!.push([u, c]); if (esLetra) sigue.letras.push(c); }
        else actual = { texto: u, caja: c, letras: esLetra ? [c] : [], pegada, glifos: [[u, c]] };
        if (!vertical && s.tam && sep > 0.35 * s.tam && !g.isSpace) espacio();
      }
      x += vertical ? w - sep * s.sentido : w + sep * s.sentido;
    }
    const base = punto(m, 0, 0);
    if (vertical) s.y -= x; else s.x += x * s.h * s.sentido;
    cortar();
    const alto = (f.isType3Font ? sube - baja : s.tam) * Math.hypot(m[2], m[3]), largo = (f.isType3Font ? sube - baja : s.tam) * Math.hypot(m[0], m[1]);
    const t: Trozo = {
      op, hasta: op, texto: palabras.length ? texto : " ", palabras, caja: palabras.length ? palabras.map((p) => p.caja).reduce(unir) : caja(m, 0, 0, x, sube),
      tam: palabras.length ? (Math.min(alto, largo) / escala) * unidad : 0, color: s.color, modo: s.modo, alfa: s.alfa, capaApagada: capas.includes(false), anotacion, base,
      girado: Math.abs(m[1]) > Math.abs(m[0]) !== vertical,
    };
    // Modo 7: las letras no se pintan, recortan lo que venga detrás hasta el siguiente «restaurar»
    if (s.modo === 7) moldes.push({ nivel: pila.length, t });
    salida.push(t);
  }
}
