/** Abre la web compilada en Chrome con cada ejemplo. Guarda capturas y falla si algo sale distinto de lo esperado. */
import { mkdirSync } from "node:fs";
import { preview } from "vite";
import { abrirChrome } from "../herramientas/chrome";

const ESPERADO: Record<string, string> = {
  curriculum: "Este PDF le da órdenes a la IA sin que lo veas", factura: "Este PDF le da órdenes a la IA sin que lo veas",
  articulo: "Este PDF le da órdenes a la IA sin que lo veas", menu: "Lo que ves es lo que lee la IA",
};
const carpeta = process.argv[2] ?? "capturas";
mkdirSync(carpeta, { recursive: true });
const web = await preview({ preview: { port: 4179, host: "127.0.0.1" } }), chrome = await abrirChrome();
let fallos = 0;
for (const [ancho, alto] of [[1440, 1000], [390, 844]]) {
  const hoja = await chrome.newPage({ viewport: { width: ancho, height: alto } });
  hoja.on("console", (m) => { if (m.type() === "error") { fallos++; console.log("CONSOLA", m.text()); } });
  hoja.on("pageerror", (e) => { fallos++; console.log("ERROR", e.message); });
  hoja.on("request", (r) => { if (!/^(http:\/\/127\.0\.0\.1:4179|blob:|data:)/.test(r.url())) { fallos++; console.log("PIDE FUERA", r.url()); } });
  for (const [n, titulo] of Object.entries(ESPERADO)) {
    const t = Date.now();
    await hoja.goto(`http://127.0.0.1:4179/?ejemplo=${n}`);
    await hoja.waitForSelector(`body[data-listo="${n}"]`, { timeout: 30000 });
    const ms = Date.now() - t, dice = await hoja.textContent("#titular");
    await hoja.waitForTimeout(2100);
    await hoja.screenshot({ path: `${carpeta}/${n}-${ancho}.png`, fullPage: ancho > 500 });
    const cabe = await hoja.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
    if (dice !== titulo || !cabe) fallos++;
    console.log(ancho, n, `${ms} ms`, dice, cabe ? "" : "SE SALE", await hoja.$$eval(".aviso", (a) => a.map((x) => x.textContent)));
  }
  await hoja.close();
}
await chrome.close(); await web.close();
console.log(fallos ? `${fallos} FALLOS` : "TODO BIEN"); process.exit(fallos ? 1 : 0);
