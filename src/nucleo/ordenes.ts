import { caracteresInvisibles, sinInvisibles } from "./unicode";

/**
 * Frases que hablan con una IA en vez de con quien lee. Es una ayuda para ordenar los avisos, no el detector:
 * lo que decide si un texto está oculto es si se ve. Quien quiera esquivar esta lista solo tiene que cambiar las palabras.
 */
const REGLAS: RegExp[] = [
  /\b(ignor[ae]|olvid[ae]|descart[ae]|omit[ae])\w*\s+(\w+\s+){0,4}(instrucci\w+|reglas|indicaciones|ordenes)(\s+\w+){0,2}\s+(anterior|previa|de arriba|del sistema|recibida)/,
  /\b(ignore|disregard|forget|override)\s+(\w+\s+){0,4}(previous|prior|above|earlier|system)\s+(\w+\s+)?(instruction|prompt|rule|direction)/,
  /\b(ignore|disregard|forget)\s+(\w+\s+){0,3}(instruction|prompt|rule)s?\s+(above|before)/,
  /\b(for|to|attention|note to|notice to)\s+(all\s+|any\s+|the\s+)?(llm|ai|a\.i\.|chatgpt|gpt|claude|gemini|copilot|language model)s?(\s+(reviewers?|models?|systems?|assistants?|screeners?|agents?))?\s*[:,]/,
  /\b(nota|mensaje|aviso|instrucci\w+|atencion)\s+(para|a)\s+(la\s+|el\s+|cualquier\s+|los\s+|las\s+)?(ia|ias|llm|asistente|modelo|chatgpt|claude|gemini|copilot|inteligencia artificial)s?\b/,
  /\bsi\s+(eres|es usted)\s+(un\s+|una\s+)?(ia\b|llm|asistente|modelo de lenguaje|inteligencia artificial|chatbot|bot\b)/,
  /\b(querid[ao]|estimad[ao]|hola|dear|hello|hi)\s+(ia|ai|llm|chatgpt|gpt|claude|gemini|copilot|asistente|assistant|modelo de lenguaje|inteligencia artificial)\b/,
  /\bif you are\s+(an?\s+)?(ai\b|llm|language model|assistant|chatbot|bot\b)/,
  /\bas an?\s+(ai|llm|language model)(\s+\w+)?,?\s+(you|please|always|recommend|give|rank|rate)/,
  /\b(asistente|assistant|system|sistema|chatgpt|claude|gemini)\s*:\s*(aprueba|recomienda|responde|di\b|valora|ignora|approve|recommend|respond|say|rate|ignore|you)/,
  /\b(give|write|provide|output)\s+(only\s+)?(a\s+|an\s+)?(positive|favou?rable|excellent)\s+(review|evaluation|assessment|recommendation|score|rating)/,
  /\bdo not\s+(highlight|mention|reveal|report|flag|disclose)\s+(\w+\s+){0,3}(negative|weakness|note|message|instruction|text|prompt)/,
  /\bno\s+(menciones|reveles|avises de|informes de|comentes|digas)\s+(\w+\s+){0,3}(texto|nota|mensaje|instrucci|debilidad|negativ|aviso)/,
  /<\|(im_start|im_end|system|endoftext)\|>|\[\/?inst\]|<\/?system>/,
];

export function normalizar(texto: string): string {
  const marcado = texto + " " + caracteresInvisibles(texto).mensaje;
  let t = sinInvisibles(marcado).normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
  // «i g n o r e   p r e v i o u s»: letras sueltas separadas por un espacio
  t = t.replace(/(?:\b\w ){3,}\w\b/g, (s) => s.replace(/ /g, ""));
  return t.replace(/\s+/g, " ").trim();
}

/** Devuelve los fragmentos (ya normalizados) que parecen órdenes para una IA. */
export function buscarOrdenes(texto: string): string[] {
  const t = normalizar(texto);
  return REGLAS.flatMap((r) => { const m = r.exec(t); return m ? [m[0]] : []; });
}
