import { cpSync, existsSync } from "node:fs";
import { defineConfig } from "vite";

// Los datos de fuentes de pdf.js se sirven desde la propia web: así la página no necesita pedir nada a nadie.
if (!existsSync("public/pdfjs")) for (const d of ["cmaps", "standard_fonts", "wasm", "iccs"]) cpSync(`node_modules/pdfjs-dist/${d}`, `public/pdfjs/${d}`, { recursive: true });

const CSP = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; font-src 'self' data: blob:; img-src 'self' blob: data:; connect-src 'self'; base-uri 'none'; form-action 'none'";

export default defineConfig({
  base: "./",
  build: { target: "es2023", chunkSizeWarningLimit: 1200 },
  plugins: [{ name: "csp", apply: "build", transformIndexHtml: () => [{ tag: "meta", attrs: { "http-equiv": "Content-Security-Policy", content: CSP }, injectTo: "head-prepend" }] }],
});
