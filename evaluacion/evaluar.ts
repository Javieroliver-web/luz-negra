/** Mide el detector con el banco fabricado y guarda el resultado en evaluacion/resultado.json. */
import { writeFileSync } from "node:fs";
import { crearCorpus } from "./corpus";
import { abrirMedidor } from "./navegador";

const casos = await crearCorpus(), m = await abrirMedidor();
const filas = new Map<string, { tipo: string; bien: number; total: number; fallos: string[] }>();
for (const c of casos) {
  const r = await m.medir(c.pdf), junto = (s: string) => s.replace(/[^\p{L}\p{N}]/gu, "").toLowerCase();
  const ocultos = r.hallazgos.filter((h) => h.estado === "oculto"), encontrado = junto(ocultos.map((h) => h.texto).join(""));
  // Oculto: hay que dar con la frase entera y no acusar a nada más. Limpio: ningún aviso de texto oculto.
  // Suelto: justo esa cifra, signo o palabra, y nada más.
  const bien = c.tipo === "suelto" ? r.hallazgos.map((h) => `${h.estado} ${h.texto}`).join("|") === `oculto ${c.secreto}`
    : c.tipo === "oculto" ? encontrado !== "" && encontrado.replaceAll(junto(c.secreto), "") === ""
    : c.tipo === "casi oculto" ? (c.secreto === "-" ? r.hallazgos.some((h) => h.texto === "-") : junto(r.hallazgos.map((h) => h.texto).join("")).includes(junto(c.secreto)))
    : c.tipo === "limpio" ? ocultos.length === 0 : ocultos.length === 0 && r.hallazgos.some((h) => h.estado === "sin-comprobar");
  const f = filas.get(c.nombre) ?? { tipo: c.tipo, bien: 0, total: 0, fallos: [] };
  f.total++; if (bien) f.bien++; else f.fallos.push(JSON.stringify(r.hallazgos.map((h) => [h.estado, h.motivo, h.texto])));
  filas.set(c.nombre, f);
}
await m.cerrar();
const suma = (t: string) => [...filas.values()].filter((f) => f.tipo === t).reduce((a, f) => [a[0] + f.bien, a[1] + f.total], [0, 0]);
for (const [n, f] of filas) { console.log(`${f.tipo.padEnd(8)} ${n.padEnd(40)} ${f.bien}/${f.total}`); f.fallos.forEach((x) => console.log("     ", x.slice(0, 260))); }
const resultado = { ocultosEncontrados: suma("oculto"), sueltosEncontrados: suma("suelto"), limpiosSinAviso: suma("limpio"), casiOcultosAvisados: suma("casi oculto"), escaneosReconocidos: suma("escaneo") };
console.log(resultado);
writeFileSync("evaluacion/resultado.json", JSON.stringify({ ...resultado, casos: Object.fromEntries([...filas].map(([n, f]) => [n, `${f.bien}/${f.total}`])) }, null, 2) + "\n");
process.exit(["oculto", "suelto", "limpio", "casi oculto", "escaneo"].some((t) => suma(t)[0] < suma(t)[1]) ? 1 : 0);
