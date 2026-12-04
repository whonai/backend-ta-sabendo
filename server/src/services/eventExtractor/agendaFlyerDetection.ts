/** Detecta flyer tipo programação (vários horários + locais na mesma OCR). */
export function looksLikeMultiEventAgenda(ocrText: string): boolean {
  const t = ocrText.trim();
  if (t.length < 120) return false;

  const timeMarkers = t.match(/\b\d{1,2}h(?:\d{2})?\b/gi) ?? [];
  const clockMarkers = t.match(/\b\d{1,2}:\d{2}\b/g) ?? [];
  const timeCount = new Set([...timeMarkers, ...clockMarkers].map((x) => x.toLowerCase())).size;

  if (timeCount >= 3) return true;

  const pipeLines = t.split(/\||\n/).filter((line) => /\d{1,2}h/i.test(line)).length;
  return pipeLines >= 3;
}