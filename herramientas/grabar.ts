/** Graba el vídeo y las imágenes para enseñar el proyecto. Hace falta ffmpeg y la web compilada. */
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { preview } from "vite";
import { abrirChrome } from "./chrome";

const sal = process.argv[2] ?? "capturas";
mkdirSync(sal, { recursive: true });
const web = await preview({ preview: { port: 4177, host: "127.0.0.1" } }), chrome = await abrirChrome(), url = "http://127.0.0.1:4177/";
// Capturas a 25 por segundo de un guion fijo: sale nítido, sin depender de lo rápido que vaya el equipo
const W = 1080, H = 1350, hoja = await chrome.newPage({ viewport: { width: 720, height: 900 }, deviceScaleFactor: 1.5 });
const abrir = async (n: string) => { await hoja.goto(`${url}?ejemplo=${n}`); await hoja.waitForSelector(`body[data-listo="${n}"]`); await hoja.evaluate(() => { document.querySelector(".hoja")!.classList.remove("barrido"); }); };
let k = 0;
const foto = async (veces = 1) => { const b = `${sal}/f`; mkdirSync(b, { recursive: true }); const o = `${b}/${String(k++).padStart(4, "0")}.jpg`; await hoja.screenshot({ path: o, type: "jpeg", quality: 92 }); for (let i = 1; i < veces; i++) { const d = `${b}/${String(k++).padStart(4, "0")}.jpg`; (await import("node:fs")).copyFileSync(o, d); } };
const lampara = (x: number, y: number) => hoja.evaluate(([a, b]) => { const e = document.querySelector<HTMLElement>(".hoja")!; e.style.setProperty("--lx", `${a}%`); e.style.setProperty("--ly", `${b}%`); }, [x, y]);
const suave = (t: number) => t * t * (3 - 2 * t);
await hoja.addInitScript(() => addEventListener("DOMContentLoaded", () => { const s = document.createElement("style"); s.textContent = "::-webkit-scrollbar{display:none}"; document.head.append(s); }));

await abrir("curriculum");
const y0 = await hoja.evaluate(() => document.querySelector(".hoja")!.getBoundingClientRect().top + scrollY - 20), y1 = await hoja.evaluate(() => { const r = document.querySelector(".hoja")!.getBoundingClientRect(); return r.bottom + scrollY - innerHeight + 20; });
// 1. El currículum normal, con la lámpara fuera
await lampara(-60, -60); await hoja.evaluate((y) => scrollTo(0, y), y0); await foto(38);
// 2. Baja la hoja mientras entra la lámpara
for (let i = 0; i <= 45; i++) { const t = suave(i / 45); await hoja.evaluate((y) => scrollTo(0, y), y0 + (y1 - y0) * t); await lampara(130 - 100 * t, 20 + 66 * t); await foto(); }
// 3. Recorre la frase escondida
for (let i = 0; i <= 60; i++) { await lampara(30 + 45 * suave(i / 60), 86); await foto(); }
// 4. Toda la hoja encendida
await hoja.evaluate(() => document.querySelector<HTMLElement>("#todo")!.click()); await foto(50);
// 5. Los avisos
await hoja.evaluate(() => document.querySelector("#lectura")!.scrollIntoView()); await hoja.evaluate(() => scrollBy(0, -30)); await foto(75);
execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-framerate", "25", "-i", `${sal}/f/%04d.jpg`, "-vf", `scale=${W}:${H},format=yuv420p`, "-c:v", "libx264", "-crf", "18", "-movflags", "+faststart", `${sal}/luz-negra.mp4`]);

const ancha = await chrome.newPage({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1.5 });
await ancha.goto(url); await ancha.waitForSelector('body[data-listo="curriculum"]'); await ancha.waitForTimeout(2200);
await ancha.screenshot({ path: "docs/portada.png", fullPage: true, clip: { x: 0, y: 0, width: 1440, height: 1400 } });
await chrome.close(); await web.close(); console.log("hecho", k, "fotogramas"); process.exit(0);
