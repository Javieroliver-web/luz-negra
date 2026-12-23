import { describe, expect, it } from "vitest";
import { comparar, repartir, type Caja } from "../src/nucleo/visible";

const lienzo = (w: number, h: number, rgb: number[]) => {
  const d = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < d.length; i += 4) d.set([...rgb, 255], i);
  return { data: d, width: w, height: h };
};
const pintar = (l: ReturnType<typeof lienzo>, c: Caja, rgb: number[]) => {
  for (let y = c.y0; y < c.y1; y++) for (let x = c.x0; x < c.x1; x++) l.data.set([...rgb, 255], (y * l.width + x) * 4);
};
const caja = { x0: 10, y0: 10, x1: 40, y1: 22 };

describe("comparar con y sin el texto", () => {
  it("si quitar el texto no cambia nada, no se ve", () => {
    expect(comparar(lienzo(50, 30, [255, 255, 255]), lienzo(50, 30, [255, 255, 255]), caja).cambio).toBe(0);
  });
  it("mide cuánto cambia si el texto se ve", () => {
    const con = lienzo(50, 30, [255, 255, 255]);
    pintar(con, { x0: 12, y0: 12, x1: 20, y1: 20 }, [0, 0, 0]);
    const r = comparar(con, lienzo(50, 30, [255, 255, 255]), caja);
    expect(r.cambio).toBe(255);
    expect(r.parte).toBeCloseTo(64 / 360, 2);
  });
  it("ignora los cambios de fuera de la caja y las cajas que se salen", () => {
    const con = lienzo(50, 30, [255, 255, 255]);
    pintar(con, { x0: 0, y0: 0, x1: 5, y1: 5 }, [0, 0, 0]);
    expect(comparar(con, lienzo(50, 30, [255, 255, 255]), caja).cambio).toBe(0);
    expect(comparar(con, con, { x0: -90, y0: 0, x1: -10, y1: 9 }).parte).toBe(0);
  });
  it("sabe si debajo había dibujo (hoja escaneada) o papel liso", () => {
    const foto = lienzo(50, 30, [255, 255, 255]);
    pintar(foto, { x0: 12, y0: 12, x1: 24, y1: 20 }, [20, 20, 20]);
    expect(comparar(foto, foto, caja).fondoConDibujo).toBe(true);
    expect(comparar(lienzo(50, 30, [9, 9, 9]), lienzo(50, 30, [9, 9, 9]), caja).fondoConDibujo).toBe(false);
  });
});

describe("repartir en tandas", () => {
  it("lo que no se pisa va en la misma tanda y lo que se pisa, en otra", () => {
    const c = (x: number, y = 0): Caja => ({ x0: x, y0: y, x1: x + 10, y1: y + 10 });
    expect(repartir([c(0), c(20), c(2), c(0, 50)])).toEqual([0, 0, 1, 0]);
  });
});
