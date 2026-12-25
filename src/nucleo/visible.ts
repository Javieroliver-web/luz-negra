export interface Caja { x0: number; y0: number; x1: number; y1: number }
export interface Pixeles { data: Uint8ClampedArray; width: number; height: number }
export interface Diferencia {
  /** Cambio (0-255) que nota el ojo al quitar el texto, sin contar el 10 % de píxeles más extremos de los que cambian. */
  cambio: number;
  /** Parte de las letras en las que se nota algo. */
  letras: number;
  /** Parte del alto de la línea en la que se nota algo. Una raya que cruza un texto invisible cambia muy poco alto. */
  alto: number;
  /** Debajo del texto hay algo dibujado. */
  fondoConDibujo: boolean;
  /** Color medio de lo que queda al quitar el texto. */
  fondo: [number, number, number];
  /** En su sitio no se ve nada, pero al quitarlo sí cambia algo al lado: es un signo que se dibuja fuera de su línea, como las raíces de LaTeX. */
  desplazada?: boolean;
}

/** Por debajo de esto, un cambio de color no se distingue. */
export const CAMBIO_MINIMO = 14;
/** Un píxel suelto no es una letra: hace falta que cambie esta parte de su caja. */
const PARTE_MINIMA = 0.006;

const recortar = (c: Caja, p: Pixeles) => [Math.max(0, Math.floor(c.x0)), Math.max(0, Math.floor(c.y0)), Math.min(p.width, Math.ceil(c.x1)), Math.min(p.height, Math.ceil(c.y1))];

/** Compara la página con el texto y sin él, letra a letra. Lo que no cambia nada, nadie lo ve. */
export function comparar(con: Pixeles, sin: Pixeles, letras: Caja[], girado = false): Diferencia {
  const cuenta = new Uint32Array(256);
  let cambian = 0, vistas = 0, n = 0, min = 255, max = 0, sr = 0, sg = 0, sb = 0, desde = Infinity, hasta = -Infinity, lado = 1;
  for (const c of letras) {
    const [x0, y0, x1, y1] = recortar(c, con);
    if (x1 <= x0 || y1 <= y0) continue;
    lado = Math.max(lado, girado ? x1 - x0 : y1 - y0);
    let suyos = 0;
    for (let y = y0; y < y1; y++) {
      for (let x = x0, i = (y * con.width + x0) * 4; x < x1; x++, i += 4) {
        const r = sin.data[i], g = sin.data[i + 1], b = sin.data[i + 2];
        const dr = con.data[i] - r, dg = con.data[i + 1] - g, db = con.data[i + 2] - b;
        sr += r; sg += g; sb += b;
        const luz = (r * 299 + g * 587 + b * 114) / 1000;
        if (luz < min) min = luz;
        if (luz > max) max = luz;
        if (!dr && !dg && !db) continue;
        // El ojo distingue sobre todo la claridad; un cambio solo de tono cuenta, pero mucho menos
        const d = Math.round(Math.max(Math.abs(dr * 299 + dg * 587 + db * 114) / 1000, 0.35 * Math.max(Math.abs(dr), Math.abs(dg), Math.abs(db))));
        if (d < 2) continue;
        cambian++; cuenta[d]++;
        if (d < CAMBIO_MINIMO) continue;
        suyos++;
        const v = girado ? x : y;
        if (v < desde) desde = v;
        if (v > hasta) hasta = v;
      }
    }
    n += (x1 - x0) * (y1 - y0);
    if (suyos > PARTE_MINIMA * (x1 - x0) * (y1 - y0)) vistas++;
  }
  if (!n) return { cambio: 0, letras: 0, alto: 0, fondoConDibujo: false, fondo: [255, 255, 255] };
  let cambio = 0;
  for (let d = 255, quedan = cambian * 0.1; d > 0; d--) {
    if (!cuenta[d]) continue;
    cambio = d;
    if ((quedan -= cuenta[d]) <= 0) break;
  }
  return { cambio, letras: vistas / letras.length, alto: hasta < desde ? 0 : (hasta - desde + 1) / lado, fondoConDibujo: max - min > 60, fondo: [sr / n, sg / n, sb / n] };
}

/** ¿Cambia algo dentro de `zona`, sin contar lo que cae en las cajas de `salvo`? */
export function cambiaEn(con: Pixeles, sin: Pixeles, zona: Caja, salvo: Caja[], minimo: number): boolean {
  const [x0, y0, x1, y1] = recortar(zona, con);
  let n = 0;
  for (let y = y0; y < y1; y++) for (let x = x0, i = (y * con.width + x0) * 4; x < x1; x++, i += 4) {
    const dr = con.data[i] - sin.data[i], dg = con.data[i + 1] - sin.data[i + 1], db = con.data[i + 2] - sin.data[i + 2];
    if (Math.abs(dr * 299 + dg * 587 + db * 114) / 1000 < CAMBIO_MINIMO || salvo.some((c) => x >= c.x0 && x < c.x1 && y >= c.y0 && y < c.y1)) continue;
    if (++n >= minimo) return true;
  }
  return false;
}

export const sePisan = (a: Caja, b: Caja) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

/** Tanda de los textos que no caben en ninguna: no se puede saber si se ven. */
export const SIN_TANDA = -1;

/**
 * Reparte los textos en tandas en las que ninguno pisa a otro. Al quitar una tanda entera, el cambio de cada caja es de
 * un solo texto: así uno oculto debajo de otro visible no se aprovecha de los píxeles del vecino.
 * Las copias del mismo texto en el mismo sitio (negrita falsa, sombras) van juntas: si se ve una, se lee.
 */
export function repartir(textos: { texto: string; caja: Caja }[], maximo: number): number[] {
  const LADO = 64, rejilla = new Map<number, number[]>(), copias = new Map<string, number[]>(), tanda: number[] = [];
  const lim = (v: number) => Math.max(-4, Math.min(400, Math.floor(v / LADO)));
  textos.forEach(({ texto, caja: c }, i) => {
    const cerca = (c.y1 - c.y0) * 0.35, iguales = copias.get(texto) ?? [];
    const copia = iguales.slice(-40).find((j) => Math.abs(textos[j].caja.x0 - c.x0) <= cerca && Math.abs(textos[j].caja.y0 - c.y0) <= cerca);
    const celdas: number[] = [], usadas = new Set<number>();
    for (let x = lim(c.x0); x <= lim(c.x1); x++) for (let y = lim(c.y0); y <= lim(c.y1); y++) {
      const k = (x + 4) * 1000 + y + 4;
      celdas.push(k);
      if (copia !== undefined) continue;
      for (const j of rejilla.get(k) ?? []) {
        if (usadas.size >= maximo) break;
        if (!usadas.has(tanda[j]) && sePisan(c, textos[j].caja)) usadas.add(tanda[j]);
      }
    }
    let t = 0;
    while (usadas.has(t)) t++;
    tanda.push(copia !== undefined ? tanda[copia] : t < maximo ? t : SIN_TANDA);
    copias.set(texto, [...iguales.slice(-40), i]);
    if (tanda[i] !== SIN_TANDA && copia === undefined) for (const k of celdas) (rejilla.get(k) ?? rejilla.set(k, []).get(k)!).push(i);
  });
  return tanda;
}
