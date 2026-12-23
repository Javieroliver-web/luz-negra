import { createServer } from "vite";
import { readFileSync } from "node:fs";
import { abrirChrome } from "../herramientas/chrome";

export interface Medida {
  ms: number; paginas: number; ordenesExtra: string[]; caracteres: { total: number; mensaje: string }; visibles: string[];
  hallazgos: { pagina: number; motivo: string; estado: string; texto: string; orden: boolean; tam: number }[]; letras: number; letrasPdfjs: number;
}
/** Abre el análisis en Chrome y devuelve una función que mide un PDF. */
export async function abrirMedidor() {
  const web = await createServer({ server: { port: 4188, host: "127.0.0.1", hmr: false, watch: null }, logLevel: "error" });
  await web.listen();
  const chrome = await abrirChrome(), hoja = await chrome.newPage();
  let actual: Uint8Array | string = "";
  await hoja.route("**/__pdf", (r) => r.fulfill({ body: Buffer.from(typeof actual === "string" ? readFileSync(actual) : actual), contentType: "application/pdf" }));
  const cargar = async () => { await hoja.goto("http://127.0.0.1:4188/evaluacion/pagina.html"); await hoja.waitForFunction(() => document.title === "lista"); };
  await cargar();
  return {
    async medir(pdf: Uint8Array | string, comparar = false, tope = 90_000): Promise<Medida> {
      actual = pdf;
      let reloj: NodeJS.Timeout | undefined;
      try {
        return await Promise.race([
          hoja.evaluate((c) => (window as never as { medir: (u: string, c: boolean) => Promise<Medida> }).medir("/__pdf", c), comparar),
          new Promise<never>((_, no) => { reloj = setTimeout(() => no(new Error("tarda demasiado")), tope); }),
        ]);
      } catch (e) { await cargar(); throw e; } finally { clearTimeout(reloj); }
    },
    async cerrar() { await chrome.close(); await web.close(); },
  };
}
