export type FlyerExtractConfidence = 'high' | 'medium' | 'low';

const CONFIDENCE_FROM_GEMINI: Record<string, FlyerExtractConfidence> = {
  alta: 'high',
  high: 'high',
  media: 'medium',
  média: 'medium',
  medium: 'medium',
  baixa: 'low',
  low: 'low',
};

export function mapGeminiConfiancaExtracao(raw: unknown): FlyerExtractConfidence | undefined {
  const key = String(raw ?? '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '');
  if (!key) return undefined;
  return CONFIDENCE_FROM_GEMINI[key];
}

export function normalizeFlyerReviewReason(raw: unknown): string | undefined {
  const text = String(raw ?? '').trim();
  if (text.length < 3) return undefined;
  return text.slice(0, 200);
}