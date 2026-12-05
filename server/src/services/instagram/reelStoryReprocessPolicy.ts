/** Reel já no Mongo mas ainda precisa de frame + Gemini? (espelha posts em InstagramCollectorService.) */
export function reelStoryNeedsGeminiReprocess(row: Record<string, unknown>): boolean {
  if (String(row.linkedEventId ?? '').trim()) {
    return false;
  }

  const status = String(row.processingStatus ?? '');

  if (status === 'ERROR' || status === 'NEW' || status === 'PROCESSING') {
    return true;
  }

  if (status === 'IGNORED') {
    const conf = row.extractionConfidence;
    if (typeof conf === 'number' && conf >= 0.45) {
      return true;
    }
    return true;
  }

  const ocr = String(row.ocrText ?? '').trim();
  if (!ocr) {
    return true;
  }

  return false;
}