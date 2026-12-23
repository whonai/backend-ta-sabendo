export type ReelStoryReprocessOptions = {
  /** Admin collect-by-url: reprocessa mesmo com OCR salvo (exceto se já há evento vinculado). */
  force?: boolean;
};

/** Reel/post já no Mongo mas ainda precisa de frame + Gemini? */
export function reelStoryNeedsGeminiReprocess(
  row: Record<string, unknown>,
  options?: ReelStoryReprocessOptions
): boolean {
  if (options?.force) {
    return true;
  }

  if (String(row.linkedEventId ?? '').trim()) {
    return false;
  }

  const status = String(row.processingStatus ?? '');

  if (status === 'ERROR' || status === 'NEW' || status === 'PROCESSING') {
    return true;
  }

  if (status === 'IGNORED') {
    return true;
  }

  /** Destrava coletas que gravaram PROCESSED sem criar evento. */
  if (status === 'PROCESSED') {
    return true;
  }

  const ocr = String(row.ocrText ?? '').trim();
  if (!ocr) {
    return true;
  }

  return false;
}