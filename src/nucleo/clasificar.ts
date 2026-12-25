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
export interface Hallazgo {
  pagina: number; motivo: Motivo; estado: Estado; texto: string; fragmentos: number[]; ordenes: string[];
  /** Son letras o cifras sueltas, lejos de cualquier texto que se vea: no cambian lo que dice una frase. */
  suelto?: boolean;
  /** Una cifra, un signo o una palabra muy corta pegada a texto que se ve: lo que pone el archivo y lo que se lee en la hoja. */
  cambia?: { lee: string; ves: string };
}

/** Se comprueban en evaluacion/. `cambio` va de 0 a 255; los tamaños, en puntos; lo demás son partes de uno. */
export const UMBRAL = { tenue: 36, letras: 0.5, alto: 0.2, diminuto: 2.2, pequeno: 3.5, cambioPequeno: 60, escaneo: 0.4 };
const TIENE_LETRAS = /[\p{L}\p{N}]/u;
const tieneLetras = (t: string) => TIENE_LETRAS.test(sinInvisibles(t));
/** Signos que cambian una cantidad si se esconden al lado de una cifra. */
const SIGNO = /^[-+−‐‑–—.,'’()%‰/€$£]{1,2}$/, CIFRA = /\p{N}/u;
/** Separación, en partes del alto de la letra, hasta la que dos textos se leen seguidos. */
const SEGUIDO = 0.7;
/** Alto mínimo, en píxeles, para fiarse de que una letra o un signo no pinta nada. Un menos de un exponente es más fino que un píxel. */
const ALTO_LETRA = 8, ALTO_SIGNO = 14;
/** Acentos que van como una letra aparte, los de «ŷ» en las fórmulas. */
const ACENTO = /^[\p{Lm}\p{Sk}\p{M}]+$/u;

/** `dif` falta cuando no se ha podido medir. */
export interface PalabraMedida { t: Trozo; p: Palabra; dif?: Diferencia }
type Juicio = { estado: Estado; motivo?: Motivo };

const altoDe = ({ t, p: { caja: c } }: PalabraMedida) => (t.girado ? c.x1 - c.x0 : c.y1 - c.y0);
const seVe = (d: Diferencia) => d.cambio >= CAMBIO_MINIMO && d.letras >= UMBRAL.letras && d.alto >= UMBRAL.alto;
/** Muy corta y sin nada en su sitio: puede estar oculta, o ser un signo de fórmula que se dibuja más abajo. Hay que mirarlo aparte. */
export const dudosa = ({ t, p, dif }: PalabraMedida) =>
  !!dif && !seVe(dif) && t.modo !== 3 && t.modo !== 7 && !t.capaApagada && t.alfa >= 0.06 && (letrasDe(p.texto).length || SIGNO.test(p.texto)) && letrasDe(p.texto).length <= 2;

/** Separa los signos y letras que no se ven de los que sí: en «9500» puede haber un 9 tapado. `medir` mira un solo signo. */
export function partir(m: PalabraMedida, medir: (letras: Caja[]) => Diferencia): PalabraMedida[] {
  const { t, p, dif } = m, g = p.glifos;
  const alto = altoDe(m), conCifra = CIFRA.test(p.texto) && alto >= ALTO_SIGNO;
  if (!dif || !g || g.length < 2 || !seVe(dif) || alto < ALTO_LETRA) return [m];
  if (dif.letras === 1 && !(conCifra && g.some(([u]) => SIGNO.test(u)))) return [m];
  const visto = g.map(([u, c]) => (!tieneLetras(u) && !(conCifra && SIGNO.test(u))) || medir([c]).letras > 0);
  if (!visto.includes(false)) return [m];
  const partes: { si: boolean; g: typeof g }[] = [];
  g.forEach((x, i) => (partes.at(-1)?.si === visto[i] ? partes.at(-1)!.g.push(x) : partes.push({ si: visto[i], g: [x] })));
  return partes.map(({ g: suyos }, i) => {
    const cajas = suyos.map(([, c]) => c), conLetra = suyos.filter(([u]) => tieneLetras(u)).map(([, c]) => c), letras = conLetra.length ? conLetra : cajas;
    return { t, p: { texto: suyos.map(([u]) => u).join(""), caja: cajas.reduce(unir), letras, pegada: i > 0 || p.pegada, glifos: suyos }, dif: medir(letras) };
  });
}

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
  return juzgar({ t, p, dif }, dibujo, ancho, alto);
}

function juzgar({ t, p, dif }: PalabraMedida, dibujo: Dibujo, ancho: number, alto: number): Juicio {
  const c = p.caja;
  if (!dif) return { estado: "sin-comprobar", motivo: "amontonado" };
  if (dif.desplazada) return { estado: "visible" };
  if (seVe(dif)) {
    if (t.tam < UMBRAL.diminuto) return { estado: "oculto", motivo: "diminuto" };
    const minimo = t.tam < UMBRAL.pequeno ? UMBRAL.cambioPequeno : UMBRAL.tenue;
    return dif.cambio < minimo ? { estado: "tenue", motivo: "tenue" } : { estado: "visible" };
  }
  // El gorro o la tilde de una fórmula («M̂») se guardan como una letra y solo pintan una tira en lo alto, del color de la letra
  if (letrasDe(p.texto).length === 1 && !CIFRA.test(p.texto) && dif.letras === 1 && dif.cambio >= UMBRAL.tenue && lejos(t.color, dif.fondo)) return { estado: "visible" };
  if (t.capaApagada) return { estado: "oculto", motivo: "capa" };
  if (t.modo === 3 || t.modo === 7) {
    return dif.fondoConDibujo && sobreEscaneo(c, dibujo, ancho, alto) ? { estado: "sin-comprobar", motivo: "escaneo" } : { estado: "oculto", motivo: "invisible" };
  }
  if (t.alfa < 0.06 || t.color === "transparent") return { estado: "oculto", motivo: "transparente" };
  if (t.tam < UMBRAL.diminuto) return { estado: "oculto", motivo: "diminuto" };
  return { estado: "oculto", motivo: lejos(t.color, dif.fondo) ? "tapado" : "mismo-color" };
}

const letrasDe = (t: string) => t.match(/[\p{L}\p{N}]/gu) ?? [];

/** Hueco entre dos palabras de la misma línea, en partes del alto de la letra. Infinito si no van en la misma línea. */
function hueco(a: PalabraMedida, b: PalabraMedida): number {
  const [c, d] = [a, b].map(({ t, p: { caja: q } }) => (t.girado ? { x0: q.y0, x1: q.y1, y0: q.x0, y1: q.x1 } : q)), alto = Math.max(c.y1 - c.y0, d.y1 - d.y0, 1);
  if (a.t.girado !== b.t.girado || Math.abs(c.y0 + c.y1 - d.y0 - d.y1) / 2 > alto * 0.6) return Infinity;
  return Math.max(0, c.x0 - d.x1, d.x0 - c.x1) / alto;
}

/** Un signo que no se ve junto a una cifra que sí cambia la cantidad: «-500» o «12,50». */
function juzgarSignos(palabras: PalabraMedida[], juicio: Juicio[], dibujo: Dibujo, ancho: number, alto: number) {
  palabras.forEach((m, i) => {
    if (juicio[i].estado !== "visible" || !SIGNO.test(m.p.texto) || m.dif?.desplazada) return;
    const seNota = !!m.dif && seVe({ ...m.dif, alto: 1 });
    if (seNota && m.dif!.cambio >= UMBRAL.tenue) return;
    const cifra = palabras.find((o, j) => juicio[j].estado === "visible" && CIFRA.test(o.p.texto) && hueco(m, o) <= SEGUIDO);
    // Un punto pequeño pinta poco: si es del color de la cifra, se ve tanto como ella
    if (!cifra || (seNota && cifra.t.color === m.t.color && cifra.t.alfa === m.t.alfa)) return;
    const j: Juicio = seNota ? { estado: "tenue", motivo: "tenue" } : juzgar(m, dibujo, ancho, alto);
    if (j.motivo !== "tapado" || altoDe(m) >= ALTO_SIGNO) juicio[i] = j;
  });
}

/**
 * Qué hacer con lo que no se ve y tiene una o dos letras. Pegado a un texto que se ve, cambia lo que dice: «500» pasa a «9500».
 * Muchos trocitos distintos son una frase partida: van en un solo aviso. Lo demás se junta en un aviso suave.
 */
function repasarSueltas(hallazgos: Hallazgo[], fragmentos: Fragmento[], palabras: PalabraMedida[], juicio: Juicio[], suyas: number[][]): Hallazgo[] {
  const sueltas = hallazgos.filter((h) => letrasDe(h.texto).length <= 2);
  if (!sueltas.length) return hallazgos;
  const vistas = palabras.filter((m, i) => juicio[i].estado === "visible" && tieneLetras(m.p.texto)), indices = (h: Hallazgo) => h.fragmentos.flatMap((id) => suyas[id]);
  const pegada = (h: Hallazgo) => indices(h).some((i) => vistas.some((o) => hueco(palabras[i], o) <= SEGUIDO));
  // Una letra que se repite sola por la hoja es un dibujo: así ponen los puntos algunas gráficas, unos encima de otros
  const dibujos = new Map<string, boolean>();
  const esDibujo = (t: string) => {
    if (letrasDe(t).length !== 1 || CIFRA.test(t)) return false;
    if (!dibujos.has(t)) dibujos.set(t, vistas.filter((m) => m.p.texto === t && !vistas.some((o) => o.p.texto !== t && hueco(m, o) <= SEGUIDO)).length >= 3);
    return dibujos.get(t)!;
  };
  const serias = new Set<Hallazgo>(), trozos: Hallazgo[] = [], suaves: Hallazgo[] = [];
  for (const h of sueltas) {
    const junto = pegada(h), importa = junto && (letrasDe(h.texto).length !== 1 || CIFRA.test(h.texto));
    if (esDibujo(h.texto) || ACENTO.test(h.texto) || (h.motivo === "tenue" && !importa) || (h.motivo === "amontonado" && !junto)) {
      for (const id of h.fragmentos) { fragmentos[id].estado = "visible"; fragmentos[id].motivo = undefined; }
    } else if (h.estado !== "oculto" || (importa && !/\p{L}/u.test(h.texto))) serias.add(h);
    else { trozos.push(h); if (junto) serias.add(h); else suaves.push(h); }
  }
  const todas = trozos.flatMap((h) => letrasDe(h.texto)), partida = todas.length > 10 && new Set(todas).size >= 6;
  const unir1 = (l: Hallazgo[], entre: string): Hallazgo => ({ ...l[0], texto: l.map((h) => h.texto).join(entre), fragmentos: l.flatMap((h) => h.fragmentos) });
  if (partida) trozos.forEach((h) => serias.delete(h));
  for (const h of serias) h.cambia = comoCambia(h, fragmentos);
  return [
    ...hallazgos.filter((h) => !sueltas.includes(h) || serias.has(h)),
    ...(partida ? [unir1(trozos, "")] : suaves.length ? [{ ...unir1(suaves, " "), suelto: true }] : []),
  ];
}

/** Lo que pone el archivo alrededor de un hallazgo y lo que se lee en la hoja, con un par de palabras a cada lado. */
function comoCambia(h: Hallazgo, fragmentos: Fragmento[]): Hallazgo["cambia"] {
  const [a, b] = [h.fragmentos[0], h.fragmentos.at(-1)!], cerca = fragmentos.slice(Math.max(0, a - 4), b + 5);
  const linea = cerca.filter((f) => {
    const [x, y] = f.id < a ? [f.id, a] : [b, f.id];
    return !fragmentos.slice(x + 1, y + 1).some((g) => g.antes === "\n");
  });
  const corto = (t: string, n: number) => t.split(/\s+/).slice(n < 0 ? n : 0, n < 0 ? undefined : n).join(" ");
  const recorte = linea.map((f) => (f.id < a ? { ...f, texto: corto(f.texto, -3) } : f.id > b ? { ...f, texto: corto(f.texto, 3) } : f));
  const lee = leer(recorte), ves = leer(recorte, (f) => !h.fragmentos.includes(f.id));
  return lee !== ves && ves ? { lee, ves } : undefined;
}

/** Une las palabras en frases y las frases ocultas seguidas en avisos. */
export function montar(palabras: PalabraMedida[], dibujo: Dibujo, pagina: number, ancho: number, alto: number) {
  const juicio = palabras.map((p) => clasificarPalabra(p, dibujo, ancho, alto));
  // Un punto o una coma sueltos no se juzgan: si no se ven, van con la palabra de antes, y así la frase no se parte en trozos
  palabras.forEach(({ p, dif }, i) => {
    const antes = juicio[i - 1];
    if (antes?.estado === "oculto" && dif && dif.cambio < CAMBIO_MINIMO && !tieneLetras(p.texto)) juicio[i] = antes;
  });
  juzgarSignos(palabras, juicio, dibujo, ancho, alto);

  const fragmentos: Fragmento[] = [], suyas: number[][] = [];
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
        suyas[f.id].push(k - 1);
      } else {
        fragmentos.push({ id: fragmentos.length, texto: p.texto, estado: m.estado, motivo: m.motivo, caja: p.caja, girado: t.girado, orden: false, antes: pendiente });
        suyas.push([k - 1]);
      }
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
  const hallazgos = repasarSueltas(sueltos, fragmentos, palabras, juicio, suyas);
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
