/** Etiquetas para que al pegar la dirección en LinkedIn salga la imagen. Tienen que llevar la dirección entera de la web. */
export function etiquetasCompartir(web: string | undefined): { tag: string; attrs: Record<string, string> }[] {
  if (!web) return [];
  const url = new URL(/^https?:/.test(web) ? web : `https://${web}`).href.replace(/\/*$/, "/");
  const og = (property: string, content: string) => ({ tag: "meta", attrs: { property, content } });
  return [
    og("og:url", url),
    og("og:image", `${url}compartir.png`),
    og("og:image:width", "1200"),
    og("og:image:height", "630"),
    og("og:image:alt", "Una lámpara revela en un currículum un mensaje escondido para la IA"),
    og("og:type", "website"),
    { tag: "meta", attrs: { name: "twitter:card", content: "summary_large_image" } },
  ];
}
