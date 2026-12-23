import { chromium } from "playwright-core";

/** Usa el Chrome instalado (o el que diga la variable CHROME): no descarga ningún navegador. */
export const abrirChrome = () => chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: "chrome" });
