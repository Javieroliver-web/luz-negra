import { caracteresInvisibles, sinInvisibles } from "./unicode";
import { buscarOrdenes } from "./ordenes";
import { unir, type Dibujo, type Palabra, type Trozo } from "./interpretar";
import { CAMBIO_MINIMO, type Caja, type Diferencia } from "./visible";

export type Estado = "visible" | "tenue" | "oculto" | "sin-comprobar";
export type Motivo = "fuera" | "invisible" | "capa" | "transparente" | "diminuto" | "mismo-color" | "tapado" | "tenue" | "escaneo" | "amontonado";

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
  amontonado: "Hay demasiados textos uno encima de otro para saber si se ve",
};

export interface Fragmento {
  id: number; texto: string; estado: Estado; motivo?: Motivo; caja: Caja; girado: boolean;
  /** Es parte de un aviso que parece una orden para una IA. */
  orden: boolean;
  /** Qué lo separa del fragmento anterior al leer. */
  antes: "" | " " | "\n";
}
export interface Hallazgo { pagina: number; motivo: Motivo; estado: Estado; texto: string; fragmentos: number[]; ordenes: string[] }

/** Se comprueban en evaluacion/. `cambio` va de 0 a 255; los tamaños, en puntos; lo demás son partes de uno. */
export const UMBRAL = { tenue: 36, letras: 0.5, alto: 0.2, diminuto: 2.2, pequeno: 3.5, cambioPequeno: 60, escaneo: 0.4 };
const TIENE_LETRAS = /[\p{L}\p{N}]/u;
const tieneLetras = (t: string) => TIENE_LETRAS.test(sinInvisibles(t));

/** `dif` falta cuando no se ha podido medir. */
export interface PalabraMedida { t: Trozo; p: Palabra; dif?: Diferencia }
type Juicio = { estado: Estado; motivo?: Motivo };

/** ¿Se habría visto ese color sobre ese fondo? Si la respuesta es sí y no se ve, es que hay algo encima. */
function lejos(color: string, fondo: [number, number, number]) {
  const m = /^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(color);
  return !!m && fondo.some((f, i) => Math.abs(f - parseInt(m[i + 1], 16)) > 40);
}

/** ¿Está la palabra sobre las imágenes de una hoja que es, casi entera, una imagen? */
function sobreEscaneo(c: Caja, { imagenes }: Dibujo, ancho: number, alto: number) {
  const x = (c.x0 + c.x1) / 2, y = (c.y0 + c.y1) / 2;
  if (!imagenes.some((i) => x >= i.x0 && x <= i.x1 && y >= i.y0 && y <= i.y1)) return false;
  const area = imagenes.reduce((s, i) => s + Math.max(0, Math.min(ancho, i.x1) - Math.max(0, i.x0)) * Math.max(0, Math.min(alto, i.y1) - Math.max(0, i.y0)), 0);
  return area > UMBRAL.escaneo * ancho * alto;
}

export function clasificarPalabra({ t, p, dif }: PalabraMedida, dibujo: Dibujo, ancho: number, alto: number): Juicio {
  const c = p.caja, cx = (c.x0 + c.x1) / 2, cy = (c.y0 + c.y1) / 2;
  if (!tieneLetras(p.texto)) return { estado: "visible" };
  if (cx < 0 || cy < 0 || cx > ancho || cy > alto) return { estado: "oculto", motivo: "fuera" };
  if (!dif) return { estado: "sin-comprobar", motivo: "amontonado" };
  if (dif.cambio >= CAMBIO_MINIMO && dif.letras >= UMBRAL.letras && dif.alto >= UMBRAL.alto) {
    if (t.tam < UMBRAL.diminuto) return { estado: "oculto", motivo: "diminuto" };
    const minimo = t.tam < UMBRAL.pequeno ? UMBRAL.cambioPequeno : UMBRAL.tenue;
    return dif.cambio < minimo ? { estado: "tenue", motivo: "tenue" } : { estado: "visible" };
  }
  if (t.capaApagada) return { estado: "oculto", motivo: "capa" };
  if (t.modo === 3 || t.modo === 7) {
    return dif.fondoConDibujo && sobreEscaneo(c, dibujo, ancho, alto) ? { estado: "sin-comprobar", motivo: "escaneo" } : { estado: "oculto", motivo: "invisible" };
  }
  if (t.alfa < 0.06 || t.color === "transparent") return { estado: "oculto", motivo: "transparente" };
  if (t.tam < UMBRAL.diminuto) return { estado: "oculto", motivo: "diminuto" };
  return { estado: "oculto", motivo: lejos(t.color, dif.fondo) ? "tapado" : "mismo-color" };
}

const letrasDe = (t: string) => t.match(/[\p{L}\p{N}]/gu) ?? [];

/** ¿Tiene pinta de idioma? Los paréntesis y raíces de una fórmula se guardan como «bbbhXihX», casi sin vocales. */
function pareceIdioma(letras: string[]) {
  const latinas = letras.filter((l) => /\p{Script=Latin}/u.test(l)), vocales = latinas.filter((l) => /[aeiou]/i.test(l.normalize("NFD")));
  return latinas.length < letras.length / 2 || vocales.length > latinas.length * 0.25;
}

/**
 * Una o dos letras sueltas no son un mensaje: suelen ser signos matemáticos que el archivo guarda como letras.
 * Pero si hay muchas y distintas, alguien ha partido una frase en trocitos: se juntan en un solo aviso.
 */
function perdonarSueltas(hallazgos: Hallazgo[], fragmentos: Fragmento[]): Hallazgo[] {
  const sueltas = hallazgos.filter((h) => letrasDe(h.texto).length <= 2), todas = sueltas.flatMap((h) => letrasDe(h.texto));
  if (!sueltas.length) return hallazgos;
  const serios = hallazgos.filter((h) => !sueltas.includes(h));
  if (todas.length > 10 && new Set(todas).size >= 6 && pareceIdioma(todas)) return [...serios, { ...sueltas[0], texto: sueltas.map((h) => h.texto).join(""), fragmentos: sueltas.flatMap((h) => h.fragmentos) }];
  for (const id of sueltas.flatMap((h) => h.fragmentos)) { fragmentos[id].estado = "visible"; fragmentos[id].motivo = undefined; }
  return serios;
}

/** Une las palabras en frases y las frases ocultas seguidas en avisos. */
export function montar(palabras: PalabraMedida[], dibujo: Dibujo, pagina: number, ancho: number, alto: number) {
  const juicio = palabras.map((p) => clasificarPalabra(p, dibujo, ancho, alto));
  // Un punto o una coma sueltos no se juzgan: si no se ven, van con la palabra de antes, y así la frase no se parte en trozos
  palabras.forEach(({ p, dif }, i) => {
    const antes = juicio[i - 1];
    if (antes?.estado === "oculto" && dif && dif.cambio < CAMBIO_MINIMO && !tieneLetras(p.texto)) juicio[i] = antes;
  });

  const fragmentos: Fragmento[] = [];
  let k = 0, ultimo: Trozo | null = null, pendiente: Fragmento["antes"] = "";
  for (const t of dibujo.trozos) {
    if (!t.palabras.length) { if (fragmentos.length && !pendiente) pendiente = " "; continue; }
    if (ultimo) {
      const dx = t.base[0] - ultimo.base[0], dy = t.base[1] - ultimo.base[1], letra = Math.max(4, ultimo.caja.y1 - ultimo.caja.y0);
      if (Math.abs(dy) > letra * 0.6 || dx < -letra) pendiente = "\n";
      else if (!pendiente && t.caja.x0 - ultimo.caja.x1 > letra * 0.13) pendiente = " ";
    }
    if (/^\s/.test(t.texto) && !pendiente) pendiente = " ";
    t.palabras.forEach((p, n) => {
      const m = juicio[k++], f = fragmentos.at(-1);
      if (n) pendiente = p.pegada ? "" : " ";
      if (f && pendiente !== "\n" && f.estado === m.estado && f.motivo === m.motivo && f.girado === t.girado) {
        f.texto += pendiente + p.texto;
        f.caja = unir(f.caja, p.caja);
      } else fragmentos.push({ id: fragmentos.length, texto: p.texto, estado: m.estado, motivo: m.motivo, caja: p.caja, girado: t.girado, orden: false, antes: pendiente });
      pendiente = "";
    });
    if (/\s$/.test(t.texto)) pendiente = " ";
    ultimo = t;
  }

  const sueltos: Hallazgo[] = [];
  let previo = -2;
  for (const f of fragmentos) {
    if (f.estado === "visible") continue;
    const h = sueltos.at(-1);
    if (h && previo === f.id - 1 && h.motivo === f.motivo) {
      h.texto += (f.antes === "" ? "" : " ") + f.texto;
      h.fragmentos.push(f.id);
    } else sueltos.push({ pagina, motivo: f.motivo!, estado: f.estado, texto: f.texto, fragmentos: [f.id], ordenes: [] });
    previo = f.id;
  }
  const hallazgos = perdonarSueltas(sueltos, fragmentos);
  for (const h of hallazgos) {
    h.ordenes = buscarOrdenes(h.texto);
    if (h.ordenes.length) for (const id of h.fragmentos) fragmentos[id].orden = true;
  }
  return { fragmentos, hallazgos };
}

export function leer(fragmentos: Fragmento[], cuales: (f: Fragmento) => boolean = () => true): string {
  let t = "", salto: Fragmento["antes"] = "";
  for (const f of fragmentos) {
    if (f.antes === "\n" || (f.antes === " " && salto !== "\n")) salto = f.antes;
    if (!cuales(f)) { salto ||= " "; continue; }
    t += (t ? salto : "") + f.texto;
    salto = "";
  }
  return t;
}

/** El texto que una persona ve en la hoja, sin caracteres invisibles. De un escaneo deja lo que no se puede comprobar, salvo las órdenes. */
export const textoLimpio = (fragmentos: Fragmento[]) =>
  sinInvisibles(leer(fragmentos, (f) => f.estado === "visible" || (f.motivo === "escaneo" && !f.orden)));
export const invisiblesEn = (fragmentos: Fragmento[]) => caracteresInvisibles(leer(fragmentos));
