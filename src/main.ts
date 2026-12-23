import "@fontsource-variable/familjen-grotesk";
import "./estilo.css";
import * as pdfjs from "pdfjs-dist";
import urlWorker from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { analizar, type Informe, type Pagina } from "./nucleo/analizar";
import { EXPLICACION, textoLimpio, type Hallazgo } from "./nucleo/clasificar";

pdfjs.GlobalWorkerOptions.workerSrc = urlWorker;

const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>(s)!;
const SVG = "http://www.w3.org/2000/svg";
const titular = $("#titular"), detalle = $("#detalle"), hojas = $("#hojas"), avisos = $("#avisos"), texto = $("#texto"), todo = $("#todo"), copiar = $("#copiar");
let turno = 0, informe: Informe | null = null, urls: string[] = [];

/** Crea un elemento. El texto del PDF entra siempre como texto, nunca como HTML. */
function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...hijos: (Node | string)[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  Object.assign(e, props);
  e.append(...hijos);
  return e;
}
const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;
const ocultosEn = (h: Hallazgo[]) => h.filter((x) => x.estado === "oculto").length;

function resumen(i: Informe): { titulo: string; detalle: string } {
  const h = i.paginas.flatMap((p) => p.hallazgos), n = ocultosEn(h);
  const ordenes = h.some((x) => x.ordenes.length) || i.extras.some((e) => e.ordenes.length) || i.caracteres.mensaje;
  const parte = i.paginasTotales > i.paginas.length ? ` Solo se han mirado las primeras ${i.paginas.length} páginas de ${i.paginasTotales}.` : "";
  const cuantos = `Hay ${plural(n, "texto oculto", "textos ocultos")}.`;
  if (ordenes) return { titulo: "Este PDF le da órdenes a la IA sin que lo veas", detalle: (n ? `${cuantos} Pasa la lámpara por la hoja para ${n === 1 ? "leerlo" : "leerlos"}.` : "No salen en la hoja: van en los datos del archivo.") + parte };
  if (n) return { titulo: "Este PDF tiene texto que tú no ves", detalle: `${cuantos} Puede ser un descuido o puede ser a propósito: léelo antes de fiarte de lo que resuma una IA.${parte}` };
  if (i.paginas.some((p) => p.ordenesVisibles.length)) return { titulo: "Este PDF le habla a la IA, pero a la vista", detalle: `No hay texto oculto. Alguna frase parece dirigida a un programa y no a ti.${parte}` };
  if (h.some((x) => x.estado === "sin-comprobar")) return { titulo: "Este PDF es un escaneo y no se puede comprobar", detalle: `Su texto es invisible y va pegado encima de una imagen. Compara lo que lee la IA con lo que ves en la hoja.${parte}` };
  if (!i.paginas.some((p) => p.fragmentos.length)) return { titulo: "Este PDF no tiene texto", detalle: `Solo lleva imágenes o dibujos. Una IA tendría que mirarlo como lo miras tú.${parte}` };
  if (h.length) return { titulo: "Este PDF tiene texto que casi no se ve", detalle: `No está oculto del todo, pero se distingue muy mal del fondo.${parte}` };
  return { titulo: "Lo que ves es lo que lee la IA", detalle: `No hay texto oculto en ${i.paginas.length === 1 ? "la página" : `las ${i.paginas.length} páginas`}.${parte}` };
}

function capaUv(p: Pagina) {
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", `0 0 ${p.ancho} ${p.alto}`);
  svg.setAttribute("aria-hidden", "true");
  const poner = (tag: string, atributos: Record<string, unknown>, contenido = "") => {
    const n = document.createElementNS(SVG, tag);
    for (const [k, v] of Object.entries(atributos)) if (v !== undefined) n.setAttribute(k, String(v));
    n.textContent = contenido;
    svg.append(n);
  };
  const minimo = p.ancho / 62;
  for (const h of p.hallazgos) {
    if (h.estado === "sin-comprobar") continue;
    const fr = h.fragmentos.map((id) => p.fragmentos[id]), clase = h.ordenes.length ? "orden" : undefined;
    if (h.motivo !== "fuera" && fr[0].caja.y1 - fr[0].caja.y0 > minimo * 0.7) {
      for (const { texto: t, caja: c } of fr) {
        const alto = c.y1 - c.y0;
        poner("text", { x: c.x0, y: c.y1 - alto * 0.2, "font-size": alto * 0.95, textLength: c.x1 - c.x0, lengthAdjust: "spacingAndGlyphs", class: clase }, t);
      }
      continue;
    }
    // Lo diminuto se amplía y lo de fuera se acerca al borde: si no, la lámpara no serviría de nada
    const x = Math.max(p.ancho * 0.05, Math.min(fr[0].caja.x0, p.ancho * 0.5)), caben = Math.floor((p.ancho * 0.95 - x) / (minimo * 0.5));
    const lineas = (h.texto.match(new RegExp(`.{1,${caben}}(\\s|$)|\\S{${caben}}`, "gu")) ?? [h.texto]).slice(0, 12);
    const altura = lineas.length * minimo * 1.3, y = Math.max(minimo * 1.5, Math.min(fr[0].caja.y1, p.alto - altura));
    poner("rect", { x: x - minimo * 0.4, y: y - minimo * 1.1, width: p.ancho * 0.95 - x + minimo * 0.8, height: altura + minimo * 0.4 });
    lineas.forEach((l, i) => poner("text", { x, y: y + i * minimo * 1.3, "font-size": minimo, class: clase }, l.trim()));
  }
  return svg;
}

function apuntar(hoja: HTMLElement, x: number, y: number) {
  hoja.style.setProperty("--lx", `${x * 100}%`);
  hoja.style.setProperty("--ly", `${y * 100}%`);
}
function apuntarA(hoja: HTMLElement, p: Pagina, h: Hallazgo) {
  const c = p.fragmentos[h.fragmentos[0]].caja, lim = (v: number) => Math.max(0.14, Math.min(0.86, v));
  apuntar(hoja, lim((c.x0 + c.x1) / 2 / p.ancho), Math.max(0.05, Math.min(0.95, (c.y0 + c.y1) / 2 / p.alto)));
}

function pintarHoja(p: Pagina, i: Informe): HTMLElement[] {
  const url = URL.createObjectURL(p.imagen), n = ocultosEn(p.hallazgos);
  urls.push(url);
  const alt = `Página ${p.numero}, tal como se ve${n ? `. Tiene ${plural(n, "texto oculto", "textos ocultos")}: están en la lista de avisos` : ""}`;
  const uv = el("div", { className: "uv" }, el("img", { src: url, alt: "" }), capaUv(p));
  const hoja = el("div", { className: "hoja", id: `hoja-${p.numero}` }, el("img", { src: url, alt }), uv);
  hoja.style.aspectRatio = `${p.ancho} / ${p.alto}`;
  const primero = p.hallazgos.find((h) => h.ordenes.length) ?? p.hallazgos.find((h) => h.estado === "oculto");
  if (primero) apuntarA(hoja, p, primero); else apuntar(hoja, 0.6, 0.3);
  if (p.numero === 1) hoja.classList.add("barrido");
  hoja.addEventListener("pointermove", (e) => {
    hoja.classList.remove("barrido");
    const r = hoja.getBoundingClientRect();
    apuntar(hoja, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
  });
  return i.paginas.length > 1 ? [hoja, el("p", { className: "numero" }, `Página ${p.numero}`)] : [hoja];
}

const ES_ORDEN = "Parece una orden para una IA.";
function aviso(clase: string, motivo: string, cita: string, boton?: HTMLElement, nota?: string) {
  const e = el("article", { className: `aviso ${clase}` }, el("p", {}, el("span", {}, motivo)), el("blockquote", {}, cita));
  if (boton) e.firstElementChild!.append(boton);
  if (nota) e.append(el("p", { className: "nota" }, nota));
  return e;
}

function pintarAvisos(i: Informe) {
  const peso = (h: Hallazgo) => (h.ordenes.length ? 0 : h.estado === "oculto" ? 1 : 2);
  const lista = i.paginas.flatMap((p) => p.hallazgos.map((h) => ({ p, h })))
    .filter(({ h }) => h.estado !== "sin-comprobar" || h.ordenes.length).sort((a, b) => peso(a.h) - peso(b.h));
  const nodos: HTMLElement[] = lista.slice(0, 30).map(({ p, h }) => {
    const ir = () => {
      const hoja = $(`#hoja-${p.numero}`);
      hoja.classList.remove("barrido");
      apuntarA(hoja, p, h);
      hoja.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    };
    const boton = el("button", { type: "button", onclick: ir }, i.paginas.length > 1 ? `Ver en la página ${p.numero}` : "Ver en la hoja");
    return aviso(h.ordenes.length ? "orden" : h.estado === "tenue" ? "suave" : "", EXPLICACION[h.motivo], h.texto, boton, h.ordenes.length ? ES_ORDEN : undefined);
  });
  if (lista.length > 30) nodos.push(el("p", {}, `Hay ${lista.length - 30} textos más. Están marcados abajo.`));
  for (const e of i.extras) if (e.ordenes.length) nodos.push(aviso("orden", `No sale en la hoja. Está en: ${e.sitio.toLowerCase()}`, e.texto, undefined, ES_ORDEN));
  const { total, mensaje } = i.caracteres;
  if (mensaje) nodos.push(aviso("orden", "Hay un mensaje escrito con letras que no se dibujan", mensaje));
  else if (total) nodos.push(aviso("suave", "Hay caracteres que no se dibujan", plural(total, "carácter invisible entre las letras", "caracteres invisibles entre las letras")));
  avisos.replaceChildren(...nodos);
}

function pintarTexto(i: Informe) {
  const nodos: (Node | string)[] = [];
  for (const p of i.paginas) {
    if (nodos.length) nodos.push("\n\n");
    const orden = new Set(p.hallazgos.filter((h) => h.ordenes.length).flatMap((h) => h.fragmentos));
    p.fragmentos.forEach((f, n) => {
      if (n) nodos.push(f.antes);
      if (f.estado === "visible" || (f.estado === "sin-comprobar" && !orden.has(f.id))) nodos.push(f.texto);
      else nodos.push(el("mark", { className: orden.has(f.id) ? "orden" : f.estado, title: EXPLICACION[f.motivo!] }, f.texto));
    });
  }
  if (i.extras.length) nodos.push(nodos.length ? "\n\n" : "", `Datos del archivo\n${i.extras.map((e) => `${e.sitio}: ${e.texto}`).join("\n")}`);
  texto.replaceChildren(...(nodos.length ? nodos : ["Nada. Este archivo no lleva texto."]));
  texto.scrollTop = 0;
}

async function abrir(datos: Promise<ArrayBuffer>, nombre: string) {
  const mio = ++turno;
  delete document.body.dataset.listo;
  try {
    const nuevo = await analizar(await datos, nombre, (h, t) => { if (mio === turno && t > 1) detalle.textContent = `Mirando la página ${Math.min(h + 1, t)} de ${t}`; }, () => mio !== turno);
    if (mio !== turno) return;
    informe = nuevo;
    urls.forEach((u) => URL.revokeObjectURL(u));
    urls = [];
    const r = resumen(nuevo);
    titular.textContent = r.titulo;
    detalle.textContent = r.detalle;
    hojas.replaceChildren(...nuevo.paginas.flatMap((p) => pintarHoja(p, nuevo)));
    pintarAvisos(nuevo);
    pintarTexto(nuevo);
    copiar.textContent = "Copiar sin lo oculto";
  } catch (e) {
    if (mio !== turno) return;
    const clave = (e as Error).name === "PasswordException";
    titular.textContent = clave ? "Este PDF tiene contraseña" : "No se ha podido abrir este archivo";
    detalle.textContent = clave ? "Quítasela con tu lector de PDF, guarda una copia y abre esa copia." : "Comprueba que es un PDF y que se abre en otro programa.";
    informe = null;
    for (const n of [hojas, avisos, texto]) n.replaceChildren();
  }
  document.body.dataset.listo = nombre;
}
function marcarEjemplo(n: string) {
  document.querySelectorAll<HTMLElement>("[data-ejemplo]").forEach((b) => (b.dataset.ejemplo === n ? b.setAttribute("aria-current", "true") : b.removeAttribute("aria-current")));
}
function abrirArchivo(f: File | undefined) {
  if (!f) return;
  marcarEjemplo("");
  void abrir(f.arrayBuffer(), f.name);
}
function abrirEjemplo(n: string) {
  marcarEjemplo(n);
  void abrir(fetch(`${import.meta.env.BASE_URL}ejemplos/${n}.pdf`).then((r) => { if (!r.ok) throw new Error(`ejemplo ${r.status}`); return r.arrayBuffer(); }), n);
}

const archivo = $<HTMLInputElement>("#archivo");
archivo.addEventListener("change", () => { abrirArchivo(archivo.files?.[0]); archivo.value = ""; });
document.querySelectorAll<HTMLElement>("[data-ejemplo]").forEach((b) => b.addEventListener("click", () => abrirEjemplo(b.dataset.ejemplo!)));
todo.addEventListener("click", () => {
  const si = hojas.classList.toggle("todo");
  todo.setAttribute("aria-pressed", String(si));
  $("#pista").textContent = si ? "Toda la hoja está bajo la luz" : "Mueve la lámpara por el papel";
});
copiar.addEventListener("click", async () => {
  if (!informe) return;
  try {
    await navigator.clipboard.writeText(informe.paginas.map((p) => textoLimpio(p.fragmentos)).join("\n\n"));
    copiar.textContent = "Copiado sin lo oculto";
  } catch { copiar.textContent = "El navegador no deja copiar"; }
});
const soltar = $("#soltar");
addEventListener("dragover", (e) => { e.preventDefault(); if (e.dataTransfer?.types.includes("Files")) soltar.hidden = false; });
addEventListener("dragleave", (e) => { if (!e.relatedTarget) soltar.hidden = true; });
addEventListener("drop", (e) => { e.preventDefault(); soltar.hidden = true; abrirArchivo(e.dataTransfer?.files[0]); });

abrirEjemplo(/^(curriculum|factura|articulo|menu)$/.exec(new URLSearchParams(location.search).get("ejemplo") ?? "")?.[0] ?? "curriculum");
