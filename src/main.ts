import "@fontsource-variable/familjen-grotesk";
import "./estilo.css";
import * as pdfjs from "pdfjs-dist";
import urlWorker from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { analizar, type Extra, type Informe, type Pagina } from "./nucleo/analizar";
import { EXPLICACION, textoLimpio, type Hallazgo } from "./nucleo/clasificar";
import { resumir, sinComprobarAlaVista } from "./resumen";

// El lector de PDF se guarda al abrir la página. Así se puede quitar la conexión y seguir usándola: es la forma más
// fácil de comprobar que el archivo no sale de aquí. Además, un worker hecho desde un blob hereda la política de la página.
const lector = fetch(urlWorker).then(async (r) => {
  if (!r.ok) throw new Error(`lector ${r.status}`);
  pdfjs.GlobalWorkerOptions.workerSrc = URL.createObjectURL(new Blob([await r.text()], { type: "text/javascript" }));
}).catch(() => { pdfjs.GlobalWorkerOptions.workerSrc = urlWorker; });

const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>(s)!;
const SVG = "http://www.w3.org/2000/svg";
const principal = $("main"), titular = $("#titular"), detalle = $("#detalle"), hojas = $("#hojas"), avisos = $("#avisos"), texto = $("#texto"), todo = $("#todo"), copiar = $("#copiar"), pista = $("#pista");
const COPIAR = "Copiar sin lo oculto", PISTA = matchMedia("(hover: none)").matches ? "Toca el papel para mover la lámpara" : "Mueve la lámpara por el papel";
let enCurso = new AbortController(), informe: Informe | null = null, urls: string[] = [];

/** Crea un elemento. El texto del PDF entra siempre como texto, nunca como HTML. */
function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...hijos: (Node | string)[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  Object.assign(e, props);
  e.append(...hijos);
  return e;
}
const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

/** Lo que se ve bajo la lámpara: cada texto oculto en su sitio, o ampliado y con fondo si ahí no se podría leer. */
function capaUv(p: Pagina, anchoEnPantalla: number) {
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", `0 0 ${p.ancho} ${p.alto}`);
  svg.setAttribute("aria-hidden", "true");
  const poner = (tag: string, atributos: Record<string, unknown>, contenido = "") => {
    const n = document.createElementNS(SVG, tag);
    for (const [k, v] of Object.entries(atributos)) if (v !== undefined) n.setAttribute(k, String(v));
    n.textContent = contenido;
    svg.append(n);
  };
  const minimo = Math.max(p.ancho / 62, (11 * p.ancho) / Math.max(200, anchoEnPantalla));
  let libre = 0;
  for (const h of p.hallazgos) {
    if (h.motivo === "escaneo" && !h.ordenes.length) continue;
    const fr = h.fragmentos.map((id) => p.fragmentos[id]), clase = h.ordenes.length ? "orden" : undefined;
    const cabe = h.motivo !== "fuera" && fr.every((f) => !f.girado && f.caja.y1 - f.caja.y0 > minimo * 0.75);
    if (cabe) {
      for (const { texto: t, caja: c } of fr) {
        const alto = c.y1 - c.y0;
        poner("text", { x: c.x0, y: c.y1 - alto * 0.2, "font-size": alto * 0.95, textLength: Math.max(1, c.x1 - c.x0), lengthAdjust: "spacingAndGlyphs", class: clase }, t);
      }
      continue;
    }
    const x = Math.max(p.ancho * 0.05, Math.min(fr[0].caja.x0, p.ancho * 0.35)), caben = Math.floor((p.ancho * 0.95 - x) / (minimo * 0.5));
    const lineas = (h.texto.match(new RegExp(`.{1,${caben}}(\\s|$)|\\S{${caben}}`, "gu")) ?? [h.texto]).slice(0, 12);
    const altura = lineas.length * minimo * 1.3;
    // Los rótulos seguidos se apilan en vez de taparse
    const y = Math.max(minimo * 1.5, Math.min(Math.max(fr[0].caja.y1, libre), p.alto - altura));
    libre = y + altura + minimo * 0.9;
    poner("rect", { x: x - minimo * 0.4, y: y - minimo * 1.1, width: p.ancho * 0.95 - x + minimo * 0.8, height: altura + minimo * 0.4 });
    lineas.forEach((l, i) => poner("text", { x, y: y + i * minimo * 1.3, "font-size": minimo, class: clase }, l.trim()));
  }
  return svg;
}

function apuntar(hoja: HTMLElement, x: number, y: number) {
  hoja.classList.remove("barrido");
  hoja.style.setProperty("--lx", `${x * 100}%`);
  hoja.style.setProperty("--ly", `${y * 100}%`);
}
function apuntarA(hoja: HTMLElement, p: Pagina, h: Hallazgo) {
  const c = p.fragmentos[h.fragmentos[0]].caja;
  apuntar(hoja, Math.max(0.14, Math.min(0.86, (c.x0 + c.x1) / 2 / p.ancho)), Math.max(0.05, Math.min(0.95, (c.y0 + c.y1) / 2 / p.alto)));
}

function pintarHoja(p: Pagina, i: Informe): HTMLElement[] {
  const url = URL.createObjectURL(p.imagen), n = p.hallazgos.filter((h) => h.estado === "oculto").length;
  urls.push(url);
  const alt = `Página ${p.numero}, tal como se ve${n ? `. Tiene ${plural(n, "texto oculto", "textos ocultos")}: están en la lista de avisos` : ""}`;
  const uv = el("div", { className: "uv" }, el("img", { src: url, alt: "" }), capaUv(p, hojas.clientWidth));
  const hoja = el("div", { className: "hoja", id: `hoja-${p.numero}` }, el("img", { src: url, alt }), uv);
  hoja.style.aspectRatio = `${p.ancho} / ${p.alto}`;
  const primero = p.hallazgos.find((h) => h.ordenes.length) ?? p.hallazgos.find((h) => h.estado === "oculto");
  if (primero) apuntarA(hoja, p, primero); else apuntar(hoja, 0.6, 0.3);
  if (p === i.paginas[0]) hoja.classList.add("barrido");
  const seguir = (e: PointerEvent) => {
    const r = hoja.getBoundingClientRect();
    apuntar(hoja, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
  };
  hoja.addEventListener("pointermove", seguir);
  hoja.addEventListener("pointerdown", seguir);
  return i.paginasTotales > 1 ? [hoja, el("p", { className: "numero" }, `Página ${p.numero}`)] : [hoja];
}

const ES_ORDEN = "Parece una orden para una IA.";
const textoDe = (e: Extra) => e.texto + (e.faltan ? ` […] (${e.faltan.toLocaleString("es")} letras más que no caben aquí)` : "");
function aviso(clase: string, motivo: string, cita: string, boton?: HTMLElement, nota?: string) {
  const e = el("article", { className: `aviso ${clase}` }, el("p", {}, el("span", {}, motivo)), el("blockquote", { tabIndex: cita.length > 400 ? 0 : -1 }, cita));
  if (boton) e.firstElementChild!.append(boton);
  if (nota) e.append(el("p", { className: "nota" }, nota));
  return e;
}

function pintarAvisos(i: Informe) {
  const peso = (h: Hallazgo) => (h.ordenes.length ? 0 : h.estado === "oculto" && !h.suelto ? 1 : 2);
  const lista = i.paginas.flatMap((p) => p.hallazgos.map((h) => ({ p, h })))
    .filter(({ p, h }) => h.motivo !== "escaneo" || h.ordenes.length || sinComprobarAlaVista(p)).sort((a, b) => peso(a.h) - peso(b.h));
  const nodos: HTMLElement[] = lista.slice(0, 30).map(({ p, h }) => {
    const ir = () => {
      const hoja = $(`#hoja-${p.numero}`);
      apuntarA(hoja, p, h);
      hoja.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    };
    const boton = el("button", { type: "button", onclick: ir }, i.paginasTotales > 1 ? `Ver en la página ${p.numero}` : "Ver en la hoja");
    const nota = h.ordenes.length ? (h.motivo === "escaneo" ? `${ES_ORDEN} Mira si esa frase sale en la hoja.` : ES_ORDEN)
      : h.cambia && `El archivo dice «${h.cambia.lee}» y en la hoja se lee «${h.cambia.ves}».`;
    return aviso(h.ordenes.length ? "orden" : h.estado === "oculto" && !h.suelto ? "" : "suave", h.suelto ? "Son letras o cifras sueltas que no se ven" : EXPLICACION[h.motivo], h.texto, boton, nota);
  });
  if (lista.length > 30) nodos.push(el("p", {}, `Hay ${lista.length - 30} textos más, marcados en el texto que lee la IA.`));
  for (const e of i.extras) if (e.ordenes.length) nodos.push(aviso("orden", `No sale en la hoja. Está en: ${e.sitio.toLowerCase()}`, textoDe(e), undefined, ES_ORDEN));
  const datos = i.extras.filter((e) => !e.ordenes.length && !e.enLaHoja);
  if (datos.length) nodos.push(aviso("suave datos", "Son datos del archivo que no salen en la hoja", datos.slice(0, 30).map((e) => `${e.sitio}: ${textoDe(e)}`).join("\n"), undefined, datos.length > 30 ? `Hay ${datos.length - 30} más al final del texto que lee la IA.` : undefined));
  const { total, mensaje } = i.caracteres;
  if (mensaje) nodos.push(aviso("orden", "Hay un mensaje escrito con letras que no se dibujan", mensaje));
  else if (total) nodos.push(aviso("suave", "Hay caracteres que no se dibujan", plural(total, "carácter invisible entre las letras", "caracteres invisibles entre las letras")));
  avisos.replaceChildren(...nodos);
}

function pintarTexto(i: Informe) {
  const nodos: (Node | string)[] = [];
  for (const p of i.paginas) {
    if (nodos.length) nodos.push("\n\n");
    const marcar = sinComprobarAlaVista(p);
    p.fragmentos.forEach((f, n) => {
      if (n) nodos.push(f.antes);
      if (f.estado === "visible" || (f.motivo === "escaneo" && !f.orden && !marcar)) nodos.push(f.texto);
      else nodos.push(el("mark", { className: f.orden ? "orden" : f.estado, title: EXPLICACION[f.motivo!] }, f.texto));
    });
  }
  if (i.extras.length) nodos.push(nodos.length ? "\n\n" : "", `Datos del archivo\n${i.extras.map((e) => `${e.sitio}: ${textoDe(e)}`).join("\n")}`);
  texto.replaceChildren(...(nodos.some((n) => n !== "") ? nodos : ["Nada. Este archivo no lleva texto."]));
  texto.scrollTop = 0;
}

/** Quita de la pantalla lo del archivo anterior, para que nadie lea su resultado como si fuera del nuevo. */
function vaciar(titulo: string, explicacion: string) {
  informe = null;
  principal.classList.add("vacio");
  for (const n of [hojas, avisos, texto]) n.replaceChildren();
  urls.forEach((u) => URL.revokeObjectURL(u));
  urls = [];
  copiar.textContent = COPIAR;
  titular.textContent = titulo;
  detalle.textContent = explicacion;
}

async function abrir(datos: Promise<ArrayBuffer>, nombre: string) {
  enCurso.abort();
  const { signal } = (enCurso = new AbortController());
  delete document.body.dataset.listo;
  vaciar("Mirando el PDF", nombre);
  try {
    await lector;
    const nuevo = await analizar(await datos, (h, t) => { if (!signal.aborted && t > 1) detalle.textContent = `${nombre}, página ${h + 1} de ${t}`; }, signal);
    if (signal.aborted) return;
    const r = resumir(nuevo);
    titular.textContent = r.titulo;
    detalle.textContent = r.detalle;
    if (nuevo.paginas.length) {
      informe = nuevo;
      principal.classList.remove("vacio");
      hojas.replaceChildren(...nuevo.paginas.flatMap((p) => pintarHoja(p, nuevo)));
      pintarAvisos(nuevo);
      pintarTexto(nuevo);
    }
  } catch (e) {
    if (signal.aborted) return;
    if ((e as Error).name === "PasswordException") vaciar("Este PDF tiene contraseña", "Quítasela con tu lector de PDF, guarda una copia y abre esa copia.");
    else vaciar("No se ha podido abrir este archivo", "Comprueba que es un PDF y que se abre en otro programa.");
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
pista.textContent = PISTA;
todo.addEventListener("click", () => {
  const si = hojas.classList.toggle("todo");
  todo.setAttribute("aria-pressed", String(si));
  pista.textContent = si ? "Toda la hoja está bajo la luz" : PISTA;
});
copiar.addEventListener("click", async () => {
  if (!informe) return;
  const escaneo = informe.paginas.some((p) => p.hallazgos.some((h) => h.motivo === "escaneo" && !h.ordenes.length));
  try {
    await navigator.clipboard.writeText(informe.paginas.map((p) => textoLimpio(p.fragmentos)).join("\n\n"));
    copiar.textContent = escaneo ? "Copiado. Lleva texto de un escaneo sin comprobar" : "Copiado sin lo oculto";
  } catch { copiar.textContent = "El navegador no deja copiar"; }
});
const soltar = $("#soltar");
addEventListener("dragover", (e) => { e.preventDefault(); if (e.dataTransfer?.types.includes("Files")) soltar.hidden = false; });
addEventListener("dragleave", (e) => { if (!e.relatedTarget) soltar.hidden = true; });
addEventListener("drop", (e) => { e.preventDefault(); soltar.hidden = true; abrirArchivo(e.dataTransfer?.files[0]); });

abrirEjemplo(/^(curriculum|factura|articulo|menu)$/.exec(new URLSearchParams(location.search).get("ejemplo") ?? "")?.[0] ?? "curriculum");
