import { caracteresInvisibles, sinInvisibles } from "./unicode";
import { buscarOrdenes } from "./ordenes";
import { unir, type Trozo } from "./interpretar";
import { sePisan, type Caja, type Diferencia } from "./visible";

export type Estado = "visible" | "tenue" | "oculto" | "sin-comprobar";
export type Motivo = "fuera" | "invisible" | "capa" | "transparente" | "diminuto" | "mismo-color" | "tapado" | "tenue" | "escaneo";

export const EXPLICACION: Record<Motivo, string> = {
  fuera: "Está fuera de los bordes de la hoja",
  invisible: "Está escrito en modo invisible",
  capa: "Está en una capa apagada",
  transparente: "Es transparente",
  diminuto: "La letra es demasiado pequeña para leerla",
  "mismo-color": "Es del mismo color que el fondo",
  tapado: "Está tapado o cortado",
  tenue: "Se distingue muy mal del fondo",
  escaneo: "Es texto invisible sobre una imagen, como en las hojas escaneadas",
};

export interface Fragmento {
  id: number; texto: string; estado: Estado; motivo?: Motivo; caja: Caja; tam: number;
  /** Qué lo separa del fragmento anterior al leer. */
  antes: "" | " " | "\n";
}
export interface Hallazgo { pagina: number; motivo: Motivo; estado: Estado; texto: string; fragmentos: number[]; ordenes: string[] }

/** Cambio de color sobre 255, parte de la caja que cambia y tamaño en puntos. Se comprueban en evaluacion/. */
export const UMBRAL = { noSeVe: 14, tenue: 36, parteMinima: 0.006, tamMinimo: 2.2 };
const TIENE_LETRAS = /[\p{L}\p{N}]/u;

export interface PalabraMedida { t: Trozo; texto: string; caja: Caja; dif: Diferencia }

/** ¿Se habría visto ese color sobre ese fondo? Si la respuesta es sí y no se ve, es que hay algo encima. */
function lejos(color: string, fondo: [number, number, number]) {
  const m = /^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(color);
  return !!m && fondo.some((f, i) => Math.abs(f - parseInt(m[i + 1], 16)) > 40);
}

export function clasificarPalabra(p: PalabraMedida, ancho: number, alto: number): { estado: Estado; motivo?: Motivo } {
  const { t, caja: c, dif } = p, cx = (c.x0 + c.x1) / 2, cy = (c.y0 + c.y1) / 2;
  if (!TIENE_LETRAS.test(sinInvisibles(p.texto))) return { estado: "visible" };
  if (cx < 0 || cy < 0 || cx > ancho || cy > alto) return { estado: "oculto", motivo: "fuera" };
  const seVe = dif.cambio >= UMBRAL.noSeVe && dif.parte >= UMBRAL.parteMinima;
  if (!seVe) {
    if (t.capaApagada) return { estado: "oculto", motivo: "capa" };
    if ((t.modo & 3) === 3) return dif.fondoConDibujo ? { estado: "sin-comprobar", motivo: "escaneo" } : { estado: "oculto", motivo: "invisible" };
    if (t.alfa < 0.06 || t.color === "transparent") return { estado: "oculto", motivo: "transparente" };
    if (t.tam < UMBRAL.tamMinimo) return { estado: "oculto", motivo: "diminuto" };
    return { estado: "oculto", motivo: dif.fondoConDibujo || lejos(t.color, dif.fondo) ? "tapado" : "mismo-color" };
  }
  if (t.tam < UMBRAL.tamMinimo) return { estado: "oculto", motivo: "diminuto" };
  return dif.cambio < UMBRAL.tenue ? { estado: "tenue", motivo: "tenue" } : { estado: "visible" };
}

/** Une las palabras en frases y las frases ocultas seguidas en avisos. */
export function montar(palabras: PalabraMedida[], trozos: Trozo[], pagina: number, ancho: number, alto: number) {
  const juicio = palabras.map((p) => clasificarPalabra(p, ancho, alto));
  // Negrita falsa y sombras: el mismo texto pintado dos veces casi en el mismo sitio. Quitar una copia no cambia nada, pero se lee.
  const repetida = palabras.map((p, i) => {
    if (juicio[i].motivo !== "mismo-color" && juicio[i].motivo !== "tapado") return false;
    const lado = (p.caja.y1 - p.caja.y0) * 0.35;
    return palabras.some((q, j) => j !== i && q.texto === p.texto && sePisan(p.caja, q.caja)
      && Math.abs(p.caja.x0 - q.caja.x0) <= lado && Math.abs(p.caja.y0 - q.caja.y0) <= lado
      && (juicio[j].estado === "visible" || (q.t.color === p.t.color && p.dif.fondoConDibujo)));
  });
  // Solo vale si se repite el texto entero: que coincida una «y» suelta con la frase de al lado no hace visible nada
  const incompletos = new Set(palabras.filter((_, i) => juicio[i].estado === "oculto" && !repetida[i]).map((p) => p.t));
  repetida.forEach((r, i) => { if (r && !incompletos.has(palabras[i].t)) juicio[i] = { estado: "visible" }; });

  // Un punto o una coma sueltos no se juzgan: si no se ven, van con la palabra de antes, y así la frase no se parte en trozos
  palabras.forEach((p, i) => {
    const antes = juicio[i - 1];
    if (antes?.estado === "oculto" && p.dif.cambio < UMBRAL.noSeVe && !TIENE_LETRAS.test(sinInvisibles(p.texto))) juicio[i] = antes;
  });

  const fragmentos: Fragmento[] = [];
  let k = 0, ultimo: Trozo | null = null, pendiente: Fragmento["antes"] = "";
  for (const t of trozos) {
    if (!t.palabras.length) { if (fragmentos.length && !pendiente) pendiente = " "; continue; }
    if (ultimo) {
      const dx = t.base[0] - ultimo.base[0], dy = t.base[1] - ultimo.base[1], alto = Math.max(4, ultimo.caja.y1 - ultimo.caja.y0);
      if (Math.abs(dy) > alto * 0.6 || dx < -alto) pendiente = "\n";
      else if (!pendiente && t.caja.x0 - ultimo.caja.x1 > alto * 0.13) pendiente = " ";
    }
    if (/^\s/.test(t.texto) && !pendiente) pendiente = " ";
    t.palabras.forEach((_, n) => {
      const p = palabras[k], m = juicio[k]; k++;
      if (n) pendiente = " ";
      const f = fragmentos.at(-1);
      if (f && pendiente !== "\n" && f.estado === m.estado && f.motivo === m.motivo) {
        f.texto += pendiente + p.texto; f.caja = unir(f.caja, p.caja);
      } else {
        fragmentos.push({ id: fragmentos.length, texto: p.texto, estado: m.estado, motivo: m.motivo, caja: p.caja, tam: t.tam, antes: pendiente });
      }
      pendiente = "";
    });
    if (/\s$/.test(t.texto)) pendiente = " ";
    ultimo = t;
  }

  const hallazgos: Hallazgo[] = [];
  let previo = -2;
  for (const f of fragmentos) {
    if (f.estado === "visible") continue;
    const h = hallazgos.at(-1);
    if (h && previo === f.id - 1 && h.motivo === f.motivo) { h.texto += (f.antes === "" ? "" : " ") + f.texto; h.fragmentos.push(f.id); }
    else hallazgos.push({ pagina, motivo: f.motivo!, estado: f.estado, texto: f.texto, fragmentos: [f.id], ordenes: [] });
    previo = f.id;
  }
  // Una o dos letras sueltas no son un mensaje: suelen ser signos matemáticos que el archivo guarda como letras
  const serios = hallazgos.filter((h) => {
    if ((h.texto.match(/[\p{L}\p{N}]/gu)?.length ?? 0) > 2) return true;
    for (const id of h.fragmentos) { fragmentos[id].estado = "visible"; fragmentos[id].motivo = undefined; }
    return false;
  });
  for (const h of serios) h.ordenes = buscarOrdenes(h.texto);
  return { fragmentos, hallazgos: serios };
}

export const leer = (fragmentos: Fragmento[], cuales: (f: Fragmento) => boolean = () => true): string => {
  let t = "", salto: Fragmento["antes"] = "";
  for (const f of fragmentos) {
    if (f.antes === "\n" || (f.antes === " " && salto !== "\n")) salto = f.antes;
    if (!cuales(f)) { salto ||= " "; continue; }
    t += (t ? salto : "") + f.texto; salto = "";
  }
  return t;
};

/** Texto sin nada oculto ni caracteres invisibles: lo que se le puede pasar a una IA con tranquilidad razonable. */
export const textoLimpio = (fragmentos: Fragmento[]) => sinInvisibles(leer(fragmentos, (f) => f.estado === "visible" || f.estado === "sin-comprobar"));
export const invisiblesEn = (fragmentos: Fragmento[]) => caracteresInvisibles(leer(fragmentos));
