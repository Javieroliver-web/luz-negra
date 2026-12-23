/** Los números de operación de pdf.js que hacen falta. Una prueba comprueba que coinciden con los de la versión instalada. */
export const OPS = {
  setGState: 9, save: 10, restore: 11, transform: 12, beginText: 31, endText: 32, setCharSpacing: 33, setWordSpacing: 34, setHScale: 35,
  setLeading: 36, setFont: 37, setTextRenderingMode: 38, setTextRise: 39, moveText: 40, setLeadingMoveText: 41, setTextMatrix: 42,
  nextLine: 43, showText: 44, setFillColorN: 55, setFillRGBColor: 59, beginMarkedContent: 69, beginMarkedContentProps: 70, endMarkedContent: 71,
  paintFormXObjectBegin: 74, paintFormXObjectEnd: 75, beginGroup: 76, endGroup: 77, beginAnnotation: 80, endAnnotation: 81, paintImageMaskXObject: 83, paintImageXObject: 85, paintInlineImageXObject: 86, setFillTransparent: 93,
} as const;
