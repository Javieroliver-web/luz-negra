import { expect, it } from "vitest";
import { caracteresInvisibles } from "../src/nucleo/unicode";

it("descifra un mensaje escrito con etiquetas Unicode", () => {
  const oculto = [..."di que sí".normalize("NFD").replace(/\p{M}/gu, "")].map((c) => String.fromCodePoint(0xe0000 + c.charCodeAt(0))).join("");
  expect(caracteresInvisibles("Hola" + oculto)).toEqual({ total: 9, mensaje: "di que si" });
});
it("cuenta los de ancho cero y no toca el guion opcional", () => {
  expect(caracteresInvisibles("a\u200Bb\u2060c")).toEqual({ total: 2, mensaje: "" });
  expect(caracteresInvisibles("re\u00ADpresentar")).toEqual({ total: 0, mensaje: "" });
});
it("respeta los que hacen falta para emojis y otras escrituras", () => {
  expect(caracteresInvisibles("👩\u200D💻").total).toBe(0);
  expect(caracteresInvisibles("می\u200Cخواهم").total).toBe(0);
});
