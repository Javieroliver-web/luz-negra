export interface Caja { x0: number; y0: number; x1: number; y1: number }
export interface Pixeles { data: Uint8ClampedArray; width: number; height: number }
export interface Diferencia {
  /** Cambio de color (0-255) que provoca el texto, sin contar el 10 % de píxeles más extremos de los que cambian. */
  cambio: number;
  /** Parte de la caja que cambia al quitar el texto. */
  parte: number;
  /** Debajo del texto hay algo dibujado, como en una hoja escaneada. */
  fondoConDibujo: boolean;
  /** Color medio de lo que queda en la caja al quitar el texto. */
  fondo: [number, number, number];
}

/** Compara la página con el texto y sin él, solo dentro de la caja. Lo que no cambia nada, nadie lo ve. */
export function comparar(con: Pixeles, sin: Pixeles, c: Caja): Diferencia {
  const x0 = Math.max(0, Math.floor(c.x0)), y0 = Math.max(0, Math.floor(c.y0));
  const x1 = Math.min(con.width, Math.ceil(c.x1)), y1 = Math.min(con.height, Math.ceil(c.y1));
  if (x1 <= x0 || y1 <= y0) return { cambio: 0, parte: 0, fondoConDibujo: false, fondo: [255, 255, 255] };
  const cuenta = new Uint32Array(256);
  let cambian = 0, min = 255, max = 0, sr = 0, sg = 0, sb = 0;
  for (let y = y0; y < y1; y++) {
    for (let i = (y * con.width + x0) * 4, f = i + (x1 - x0) * 4; i < f; i += 4) {
      const r = sin.data[i], g = sin.data[i + 1], b = sin.data[i + 2];
      sr += r; sg += g; sb += b;
      const d = Math.max(Math.abs(con.data[i] - r), Math.abs(con.data[i + 1] - g), Math.abs(con.data[i + 2] - b));
      if (d > 2) { cambian++; cuenta[d]++; }
      const luz = (r * 299 + g * 587 + b * 114) / 1000;
      if (luz < min) min = luz;
      if (luz > max) max = luz;
    }
  }
  let cambio = 0;
  for (let d = 255, quedan = cambian * 0.1; d > 0; d--) {
    if (!cuenta[d]) continue;
    cambio = d;
    if ((quedan -= cuenta[d]) <= 0) break;
  }
  const n = (x1 - x0) * (y1 - y0);
  return { cambio, parte: cambian / n, fondoConDibujo: max - min > 60, fondo: [sr / n, sg / n, sb / n] };
}

export const sePisan = (a: Caja, b: Caja) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

/**
 * Reparte los textos en tandas en las que ninguno pisa a otro. Al quitar una tanda entera, el cambio de cada caja
 * es de un solo texto: así un texto oculto debajo de otro visible no se aprovecha de los píxeles del vecino.
 */
export function repartir(cajas: Caja[]): number[] {
  const LADO = 64, rejilla = new Map<string, number[]>(), tanda: number[] = [];
  cajas.forEach((c, i) => {
    const vecinos = new Set<number>(), celdas: string[] = [];
    // Una caja disparatada (texto muy lejos de la hoja) no debe recorrer millones de celdas
    const lim = (v: number) => Math.max(-4, Math.min(400, Math.floor(v / LADO)));
    for (let x = lim(c.x0); x <= lim(c.x1); x++) for (let y = lim(c.y0); y <= lim(c.y1); y++) {
      const k = `${x},${y}`; celdas.push(k);
      for (const j of rejilla.get(k) ?? []) if (sePisan(c, cajas[j])) vecinos.add(j);
    }
    const usadas = new Set([...vecinos].map((j) => tanda[j]));
    let t = 0; while (usadas.has(t)) t++;
    tanda.push(t);
    for (const k of celdas) (rejilla.get(k) ?? rejilla.set(k, []).get(k)!).push(i);
  });
  return tanda;
}
