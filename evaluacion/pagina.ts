import * as pdfjs from "pdfjs-dist";
import urlWorker from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { analizar } from "../src/nucleo/analizar";

pdfjs.GlobalWorkerOptions.workerSrc = urlWorker;
/** Lo que dice pdf.js por su cuenta, para comprobar que no se pierde texto por el camino. */
async function textoDePdfjs(b: ArrayBuffer, paginas: number) {
  const tarea = pdfjs.getDocument({ data: new Uint8Array(b), verbosity: 0 }), doc = await tarea.promise;
  let t = "";
  for (let n = 1; n <= paginas; n++) t += (await (await doc.getPage(n)).getTextContent({ disableNormalization: true } as never)).items.map((i) => ("str" in i ? i.str : "")).join("");
  await tarea.destroy();
  return t;
}
Object.assign(window, {
  async medir(url: string, comparar: boolean) {
    const b = await (await fetch(url)).arrayBuffer(), t0 = performance.now(), i = await analizar(b.slice(0)), ms = performance.now() - t0;
    const limpio = (s: string) => s.replace(/\s/g, "").length;
    return {
      ms, paginas: i.paginas.length, ordenesExtra: i.extras.filter((e) => e.ordenes.length).map((e) => e.sitio),
      caracteres: i.caracteres, visibles: i.paginas.flatMap((p) => p.ordenesVisibles),
      hallazgos: i.paginas.flatMap((p) => p.hallazgos.map(({ pagina, motivo, estado, texto, ordenes, fragmentos }) => ({ pagina, motivo, estado, texto, orden: ordenes.length > 0, tam: p.fragmentos[fragmentos[0]].caja.y1 - p.fragmentos[fragmentos[0]].caja.y0 }))),
      letras: limpio(i.paginas.flatMap((p) => p.fragmentos.map((f) => f.texto)).join("")),
      letrasPdfjs: comparar ? limpio(await textoDePdfjs(b, i.paginas.length)) : 0,
    };
  },
});
document.title = "lista";
