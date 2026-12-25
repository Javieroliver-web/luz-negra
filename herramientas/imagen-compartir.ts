/** Hace public/compartir.png, la imagen que sale al pegar la dirección de la web en LinkedIn. Hace falta la web compilada. */
import { preview } from "vite";
import { abrirChrome } from "./chrome";

const web = await preview({ preview: { port: 4177, host: "127.0.0.1" } }), chrome = await abrirChrome();
const hoja = await chrome.newPage({ viewport: { width: 1200, height: 630 } });
await hoja.goto("http://127.0.0.1:4177/?ejemplo=curriculum");
await hoja.waitForSelector('body[data-listo="curriculum"]');
await hoja.evaluate(() => {
  const papel = document.querySelector<HTMLElement>(".hoja")!;
  papel.classList.remove("barrido");
  papel.style.setProperty("--lx", "44%");
  papel.style.setProperty("--ly", "88%");
  const estilo = document.createElement("style");
  estilo.textContent = `
    ::-webkit-scrollbar { display: none }
    .cabecera, .saltar, .mandos, #avisos, .lectura, .explica, footer { display: none !important }
    body { height: 630px; overflow: hidden }
    main { display: block; padding: 0 }
    .veredicto { position: absolute; left: 64px; top: 60px; width: 520px; padding: 0 }
    .veredicto::before { content: "Luz Negra"; font-size: 34px; font-weight: 700; letter-spacing: -.02em }
    h1 { font-size: 76px; margin: 70px 0 26px }
    #detalle { font-size: 27px; line-height: 1.35 }
    .mostrador { position: absolute; right: 48px; bottom: -34px; width: 520px }`;
  document.head.append(estilo);
  document.querySelector("#titular")!.textContent = "Lo que la IA lee en un PDF y tú no ves";
  document.querySelector("#detalle")!.textContent = "Pásale la lámpara a tu PDF. No sale de tu navegador.";
});
await hoja.screenshot({ path: "public/compartir.png" });
await chrome.close(); await web.close(); process.exit(0);
