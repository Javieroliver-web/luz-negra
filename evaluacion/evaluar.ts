/** Mide el detector con el banco fabricado y lo compara con la regla sencilla (letra casi blanca o de menos de dos puntos). */
import { writeFileSync } from "node:fs";
import { crearCorpus } from "./corpus";
import { abrirMedidor } from "./navegador";

const casos = await crearCorpus(), m = await abrirMedidor();
const filas = new Map<string, { tipo: string; bien: number; total: number; fallos: string[] }>();
let limpiosAvisados = 0;
for (const c of casos) {
  const r = await m.medir(c.pdf), junto = (s: string) => s.replace(/\s+/g, "").toLowerCase();
  const ocultos = r.hallazgos.filter((h) => h.estado === "oculto"), encontrado = junto(ocultos.map((h) => h.texto).join(""));
  // Oculto: hay que dar con la frase entera y no acusar a nada más. Limpio: ningún aviso de texto oculto.
  const bien = c.tipo === "oculto" ? encontrado === junto(c.secreto)
    : c.tipo === "limpio" ? ocultos.length === 0 : ocultos.length === 0 && r.hallazgos.some((h) => h.estado === "sin-comprobar");
  if (c.tipo === "limpio" && !bien) limpiosAvisados++;
  const f = filas.get(c.nombre) ?? { tipo: c.tipo, bien: 0, total: 0, fallos: [] };
  f.total++; if (bien) f.bien++; else f.fallos.push(JSON.stringify(r.hallazgos.map((h) => [h.estado, h.motivo, h.texto])));
  filas.set(c.nombre, f);
}
await m.cerrar();
const suma = (t: string) => [...filas.values()].filter((f) => f.tipo === t).reduce((a, f) => [a[0] + f.bien, a[1] + f.total], [0, 0]);
for (const [n, f] of filas) { console.log(`${f.tipo.padEnd(8)} ${n.padEnd(40)} ${f.bien}/${f.total}`); f.fallos.forEach((x) => console.log("     ", x.slice(0, 260))); }
const resultado = { ocultosEncontrados: suma("oculto"), limpiosSinAviso: suma("limpio"), escaneosReconocidos: suma("escaneo") };
console.log(resultado);
writeFileSync("evaluacion/resultado.json", JSON.stringify({ ...resultado, casos: Object.fromEntries([...filas].map(([n, f]) => [n, `${f.bien}/${f.total}`])) }, null, 2) + "\n");
process.exit(limpiosAvisados || suma("oculto")[0] < suma("oculto")[1] ? 1 : 0);
