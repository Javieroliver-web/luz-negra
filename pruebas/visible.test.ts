import { describe, expect, it } from "vitest";
import { cambiaEn, comparar, repartir, SIN_TANDA, type Caja } from "../src/nucleo/visible";

const lienzo = (rgb: number[], w = 60, h = 30) => {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < data.length; i += 4) data.set([...rgb, 255], i);
  return { data, width: w, height: h };
};
const pintar = (l: ReturnType<typeof lienzo>, x0: number, y0: number, x1: number, y1: number, rgb: number[]) => {
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) l.data.set([...rgb, 255], (y * l.width + x) * 4);
  return l;
};
const BLANCO = [255, 255, 255], NEGRO = [0, 0, 0];
const letras: Caja[] = [0, 1, 2, 3].map((n) => ({ x0: 10 + n * 10, y0: 10, x1: 20 + n * 10, y1: 22 }));

describe("comparar con y sin el texto", () => {
  it("si quitar el texto no cambia nada, no se ve", () => expect(comparar(lienzo(BLANCO), lienzo(BLANCO), letras)).toMatchObject({ cambio: 0, letras: 0, alto: 0 }));
  it("cuenta en cuántas letras se nota y en qué parte del alto", () => {
    const con = pintar(pintar(lienzo(BLANCO), 12, 12, 18, 21, NEGRO), 22, 12, 28, 21, NEGRO);
    expect(comparar(con, lienzo(BLANCO), letras)).toMatchObject({ cambio: 255, letras: 0.5, alto: 0.75 });
  });
  it("una raya que cruza un texto invisible cambia muy poco alto", () => expect(comparar(pintar(lienzo(BLANCO), 0, 15, 60, 16, NEGRO), lienzo(BLANCO), letras).alto).toBeLessThan(0.1));
  it("un cambio solo de azul pesa mucho menos que uno de claridad", () => {
    expect(comparar(pintar(lienzo(BLANCO), 10, 10, 50, 22, [255, 255, 204]), lienzo(BLANCO), letras).cambio).toBeLessThan(25);
    expect(comparar(pintar(lienzo(BLANCO), 10, 10, 50, 22, [204, 204, 204]), lienzo(BLANCO), letras).cambio).toBe(51);
  });
  it("las cajas de fuera de la hoja no cuentan", () => expect(comparar(lienzo(NEGRO), lienzo(BLANCO), [{ x0: -90, y0: 0, x1: -10, y1: 9 }]).letras).toBe(0));
  it("sabe si debajo había dibujo o papel liso", () => {
    const foto = pintar(lienzo(BLANCO), 12, 12, 24, 20, [20, 20, 20]);
    expect(comparar(foto, foto, letras).fondoConDibujo).toBe(true);
    expect(comparar(lienzo([9, 9, 9]), lienzo([9, 9, 9]), letras).fondoConDibujo).toBe(false);
  });
});

it("encuentra lo que se dibuja alrededor sin contar lo que se le dice", () => {
  const con = pintar(lienzo(BLANCO), 30, 20, 36, 26, NEGRO), zona: Caja = { x0: 5, y0: 5, x1: 50, y1: 29 };
  expect(cambiaEn(con, lienzo(BLANCO), zona, [], 4)).toBe(true);
  expect(cambiaEn(con, lienzo(BLANCO), zona, [{ x0: 29, y0: 19, x1: 37, y1: 27 }], 4)).toBe(false);
  expect(cambiaEn(con, lienzo(BLANCO), { ...zona, x1: 20 }, [], 4)).toBe(false);
});

describe("repartir en tandas", () => {
  const t = (texto: string, x: number, y = 0) => ({ texto, caja: { x0: x, y0: y, x1: x + 20, y1: y + 10 } });
  it("lo que no se pisa va junto, lo que se pisa va aparte y las copias van con su original", () =>
    expect(repartir([t("a", 0), t("b", 30), t("c", 5), t("d", 0, 50), t("a", 1)], 8)).toEqual([0, 0, 1, 0, 0]));
  it("lo que no cabe se queda sin tanda en vez de colarse con un vecino", () =>
    expect(repartir(["a", "b", "c", "d"].map((x) => t(x, 0)), 2)).toEqual([0, 1, SIN_TANDA, SIN_TANDA]));
  it("no se atasca con miles de textos en el mismo sitio", () => {
    const antes = performance.now();
    repartir(Array.from({ length: 40_000 }, (_, i) => t(`t${i}`, 0)), 24);
    expect(performance.now() - antes).toBeLessThan(1500);
  });
});
