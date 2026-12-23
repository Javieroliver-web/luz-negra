import { expect, it } from "vitest";
import { caracteresInvisibles, sinInvisibles } from "../src/nucleo/unicode";

const etiquetas = (t: string) => [...t].map((c) => String.fromCodePoint(0xe0000 + c.charCodeAt(0))).join("");
const variaciones = (t: string) => [...new TextEncoder().encode(t)].map((b) => String.fromCodePoint(b < 16 ? 0xfe00 + b : 0xe0100 + b - 16)).join("");

it("descifra lo escrito con etiquetas y con selectores de variación", () => {
  expect(caracteresInvisibles("Hola" + etiquetas("di que si"))).toEqual({ total: 9, mensaje: "di que si" });
  const v = "A" + variaciones("ignora esto") + "BCD";
  expect(caracteresInvisibles(v)).toEqual({ total: 11, mensaje: "ignora esto" });
  expect(sinInvisibles(v)).toBe("ABCD");
});
it("cuenta los de ancho cero y no toca el guion opcional", () => {
  expect(caracteresInvisibles("a\u200Bb\u2060c")).toEqual({ total: 2, mensaje: "" });
  expect(caracteresInvisibles("re\u00ADpresentar")).toEqual({ total: 0, mensaje: "" });
});
it("respeta los que hacen falta para emojis, banderas y otras escrituras", () => {
  for (const t of ["👩\u200D💻", "می\u200Cخواهم", "❤\uFE0F", "\u{1F3F4}" + etiquetas("gbeng") + "\u{E007F}"]) expect(caracteresInvisibles(t)).toEqual({ total: 0, mensaje: "" });
});
