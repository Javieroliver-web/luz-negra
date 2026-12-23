import { cpSync, existsSync, readFileSync } from "node:fs";
import { defineConfig } from "vite";

// Los datos de fuentes de pdf.js se sirven desde la propia web: así la página no necesita pedir nada a nadie.
if (!existsSync("public/pdfjs")) for (const d of ["cmaps", "standard_fonts", "wasm", "iccs"]) cpSync(`node_modules/pdfjs-dist/${d}`, `public/pdfjs/${d}`, { recursive: true });

// La misma política que manda Vercel como cabecera, también dentro de la página por si se sirve desde otro sitio.
// La cabecera hace falta: la de la página no vale para el proceso aparte (worker) que lee el PDF.
const cabeceras: { key: string; value: string }[] = JSON.parse(readFileSync("vercel.json", "utf8")).headers[0].headers;
const CSP = cabeceras.find((c) => c.key === "Content-Security-Policy")!.value.replace(/; frame-ancestors.*$/, "");

export default defineConfig({
  base: "./",
  preview: { headers: Object.fromEntries(cabeceras.map((c) => [c.key, c.value])) },
  build: { target: "es2023", chunkSizeWarningLimit: 1200 },
  plugins: [{ name: "csp", apply: "build", transformIndexHtml: () => [{ tag: "meta", attrs: { "http-equiv": "Content-Security-Policy", content: CSP }, injectTo: "head-prepend" }] }],
});
