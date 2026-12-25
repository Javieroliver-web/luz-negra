import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { etiquetasCompartir } from "../herramientas/compartir";

it("con la dirección de la web, la imagen lleva la dirección entera", () => {
  const e = etiquetasCompartir("luz-negra.vercel.app").map((x) => [x.attrs.property ?? x.attrs.name, x.attrs.content]);
  expect(e).toContainEqual(["og:url", "https://luz-negra.vercel.app/"]);
  expect(e).toContainEqual(["og:image", "https://luz-negra.vercel.app/compartir.png"]);
  expect(etiquetasCompartir("https://ejemplo.es/luz/")[1].attrs.content).toBe("https://ejemplo.es/luz/compartir.png");
});
it("sin dirección no pone nada: a medias no funcionaría", () => {
  expect(etiquetasCompartir(undefined)).toEqual([]);
  expect(etiquetasCompartir("")).toEqual([]);
});
it("la imagen existe y mide lo que se dice", () => {
  const png = readFileSync("public/compartir.png"), dicho = (n: string) => Number(etiquetasCompartir("x.es").find((x) => x.attrs.property === n)!.attrs.content);
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([dicho("og:image:width"), dicho("og:image:height")]);
});
