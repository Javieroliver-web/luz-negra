import { expect, it } from "vitest";
import { OPS } from "../src/nucleo/ops";
import { interpretar } from "../src/nucleo/interpretar";

const g = (s: string) => [...s].map((c) => ({ unicode: c, width: c === " " ? 250 : 500, isSpace: c === " " }));
const fuente = { fontMatrix: [0.001, 0, 0, 0.001, 0, 0], vertical: false, isType3Font: false, ascent: 0.8, descent: -0.2 };
const correr = (ops: [number, unknown[]][], capas = () => true) =>
  interpretar({ fnArray: ops.map((o) => o[0]), argsArray: ops.map((o) => o[1]) }, [1, 0, 0, -1, 0, 800], () => fuente, capas);

it("sitúa el texto y separa las palabras", () => {
  const [t] = correr([[OPS.beginText, []], [OPS.setFont, ["f", 10]], [OPS.setTextMatrix, [[1, 0, 0, 1, 100, 700]]], [OPS.showText, [g("Hola tú")]]]);
  expect(t.texto).toBe("Hola tú");
  expect(t.tam).toBeCloseTo(10);
  expect(t.palabras.map((p) => p.texto)).toEqual(["Hola", "tú"]);
  expect(t.palabras[0].caja).toEqual({ x0: 100, y0: 92, x1: 120, y1: 102 });
  expect(t.palabras[1].caja.x0).toBeCloseTo(122.5);
});
it("un salto grande dentro de la línea es un espacio y un ajuste pequeño no", () => {
  const [t] = correr([[OPS.setFont, ["f", 10]], [OPS.showText, [[...g("ab"), -20, ...g("c"), -400, ...g("d")]]]]);
  expect(t.texto).toBe("abc d");
});
it("lleva la cuenta de color, modo, transparencia, escala y restauraciones", () => {
  const r = correr([
    [OPS.setFont, ["f", 10]], [OPS.save, []], [OPS.transform, [0.1, 0, 0, 0.1, 0, 0]], [OPS.setFillRGBColor, ["#ffffff"]],
    [OPS.setTextRenderingMode, [3]], [OPS.setGState, [[["ca", 0]]]], [OPS.showText, [g("a")]], [OPS.restore, []], [OPS.showText, [g("b")]],
  ]);
  expect(r.map((t) => [t.color, t.modo, t.alfa, Math.round(t.tam * 10) / 10])).toEqual([["#ffffff", 3, 0, 1], ["#000000", 0, 1, 10]]);
});
it("marca lo que está en una capa apagada", () => {
  const r = correr([[OPS.setFont, ["f", 10]], [OPS.beginMarkedContentProps, ["OC", { id: "x" }]], [OPS.beginMarkedContent, ["P"]],
    [OPS.showText, [g("a")]], [OPS.endMarkedContent, []], [OPS.endMarkedContent, []], [OPS.showText, [g("b")]]], () => false);
  expect(r.map((t) => t.capaApagada)).toEqual([true, false]);
});
it("los números de operación son los de pdf.js", async () => {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  for (const [n, v] of Object.entries(OPS)) expect([n, (pdfjs.OPS as Record<string, number>)[n]]).toEqual([n, v]);
});
