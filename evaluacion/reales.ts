/** Pasa el detector por PDF de verdad que haya en el ordenador. Los nombres y textos se quedan en evaluacion/corpus, que no va a git. */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { abrirMedidor } from "./navegador";

const vistos = new Set<string>(), m = await abrirMedidor(), salida: object[] = [];
let archivos = 0, paginas = 0, avisados = 0, fallos = 0, letras = 0, letrasPdfjs = 0, ms = 0;
for (const r of readFileSync("evaluacion/corpus/lista.txt", "utf8").split("\n").map((x) => x.trim()).filter(Boolean)) {
  const ruta = r.replace(/^\/([a-z])\//, "$1:/");
  try {
    const huella = createHash("sha1").update(readFileSync(ruta)).digest("hex");
    if (vistos.has(huella)) continue;
    vistos.add(huella);
    const x = await m.medir(ruta, true);
    archivos++; paginas += x.paginas; ms += x.ms; letras += x.letras; letrasPdfjs += x.letrasPdfjs;
    const h = x.hallazgos.filter((y) => y.estado !== "sin-comprobar");
    if (h.some((y) => y.estado === "oculto")) avisados++;
    salida.push({ ruta, paginas: x.paginas, ms: Math.round(x.ms), letras: x.letras, letrasPdfjs: x.letrasPdfjs, escaneo: x.hallazgos.length - h.length, visibles: x.visibles, extra: x.ordenesExtra, caracteres: x.caracteres.total, hallazgos: h });
  } catch (e) { fallos++; salida.push({ ruta, error: String(e).slice(0, 200) }); }
  writeFileSync("evaluacion/corpus/reales.json", JSON.stringify(salida, null, 1));
}
await m.cerrar();
console.log({ archivos, paginas, avisados, fallos, letras, letrasPdfjs, msPorPagina: Math.round(ms / paginas) });
process.exit(0);
