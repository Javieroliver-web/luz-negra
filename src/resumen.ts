import type { Informe, Pagina } from "./nucleo/analizar";
import { buscarOrdenes } from "./nucleo/ordenes";

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;
const letras = (t: string) => t.replace(/\s/g, "").length;

/** Una página que mezcla texto normal con texto invisible sobre una imagen no es un escaneo corriente: ese texto se enseña. */
export function sinComprobarAlaVista(p: Pick<Pagina, "fragmentos">): boolean {
  const suma = (visible: boolean) => p.fragmentos.filter((f) => (f.estado === "visible") === visible && (visible || f.motivo === "escaneo")).reduce((s, f) => s + letras(f.texto), 0);
  return suma(true) > 40 && suma(false) > 0;
}

function listaDePaginas(n: number[]): string {
  if (n.length === 1) return `la página ${n[0]}`;
  if (n.length > 6) return `${n.length} páginas`;
  return `las páginas ${n.slice(0, -1).join(", ")} y ${n.at(-1)}`;
}

/** El titular y su explicación. Nunca debe dar por bueno algo que no se ha comprobado. */
export function resumir(i: Pick<Informe, "paginasTotales" | "paginas" | "extras" | "fallidas" | "caracteres">): { titulo: string; detalle: string } {
  const h = i.paginas.flatMap((p) => p.hallazgos), n = h.filter((x) => x.estado === "oculto" && !x.suelto).length, conOrden = h.filter((x) => x.ordenes.length);
  const miradas = i.paginas.length + i.fallidas.length, escaneadas = i.paginas.filter((p) => p.hallazgos.some((x) => x.estado === "sin-comprobar"));
  const faltan = [
    i.fallidas.length ? `No se ha podido comprobar ${listaDePaginas(i.fallidas)}.` : "",
    i.paginasTotales > miradas ? `Solo se miran las ${miradas} primeras páginas: ${i.paginasTotales - miradas === 1 ? "queda 1" : `quedan ${i.paginasTotales - miradas}`} sin mirar.` : "",
  ].filter(Boolean).join(" ");
  const con = (titulo: string, detalle: string) => ({ titulo, detalle: [detalle.trim(), faltan].filter(Boolean).join(" ") });
  const sueltas = h.some((x) => x.suelto) ? "hay letras sueltas que no se ven" : "";
  const cuantos = `Hay ${plural(n, "texto oculto", "textos ocultos")}.`;

  if (!i.paginas.length) return { titulo: "Este PDF no se ha podido comprobar", detalle: "Es demasiado complejo o está mal hecho. Ábrelo en otro programa antes de pasárselo a una IA." };
  if (conOrden.some((x) => x.estado === "oculto")) return con("Este PDF le da órdenes a la IA sin que lo veas", `${cuantos} Pasa la lámpara por la hoja para ${n === 1 ? "leerlo" : "leerlos"}.`);
  if (i.extras.some((e) => e.ordenes.length)) return con("Este PDF le da órdenes a la IA sin que lo veas", "No salen en la hoja: van en los datos del archivo.");
  if (buscarOrdenes(i.caracteres.mensaje).length) return con("Este PDF le da órdenes a la IA sin que lo veas", "Van escritas con caracteres que no se dibujan.");
  if (conOrden.some((x) => x.motivo === "tenue")) return con("Este PDF le da órdenes a la IA con letras que casi no se ven", "Pasa la lámpara por la hoja para leerlas.");
  if (conOrden.length) return con("Puede que este PDF le dé órdenes a la IA", "La frase va en texto invisible, así que no se puede saber si también se ve. Búscala en la hoja.");
  if (n) return con("Este PDF tiene texto que tú no ves", `${cuantos} Puede ser un descuido o puede ser a propósito: léelo antes de fiarte de lo que resuma una IA.`);
  if (i.caracteres.mensaje) return con("Este PDF tiene texto que tú no ves", "Va escrito con caracteres que no se dibujan.");
  if (i.paginas.some((p) => p.ordenesVisibles.length)) return con("Este PDF le habla a la IA, pero a la vista", `Alguna frase parece dirigida a un programa y no a ti. ${sueltas ? `Además, ${sueltas}` : "No se ha encontrado texto oculto"}.`);
  const aparte = i.extras.filter((e) => !e.enLaHoja), otros = aparte.length ? "El archivo lleva además datos que no salen en la hoja: están en los avisos." : "";
  if (escaneadas.length === i.paginas.length) return con("Este PDF no se puede comprobar", `Parece un escaneo: su texto es invisible y va pegado encima de una imagen. Compara lo que lee la IA con lo que ves en la hoja. ${otros}`);
  if (escaneadas.length) return con("Este PDF tiene partes que no se pueden comprobar", `En ${listaDePaginas(escaneadas.map((p) => p.numero))} hay texto invisible sobre una imagen. En lo demás ${sueltas || "no se ha encontrado texto oculto"}. ${otros}`);
  if (!i.paginas.some((p) => p.fragmentos.length)) return con("Este PDF no tiene texto", `Solo lleva imágenes o dibujos. Una IA tendría que mirarlo como lo miras tú. ${otros}`);
  if (sueltas) return con("Este PDF tiene alguna letra suelta que no se ve", `Va lejos del resto del texto, así que no cambia ninguna frase. Suele ser un descuido. ${otros}`);
  if (h.length) return con("Este PDF tiene texto que casi no se ve", `No está oculto del todo, pero se distingue muy mal del fondo. ${otros}`);
  if (faltan) return con("No hay texto oculto en lo que se ha mirado", otros);
  if (aparte.some((e) => !e.corriente)) return con("En la hoja no hay nada oculto, pero el archivo lleva más datos", "Una IA puede leerlos y tú no los ves en la hoja: están en los avisos.");
  return con("Lo que ves es lo que lee la IA", `No se ha encontrado texto oculto en ${i.paginas.length === 1 ? "la página" : `las ${i.paginas.length} páginas`}. ${otros}`);
}
