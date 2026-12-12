import { isValidYmd } from '../../utils/eventSchedule';
import type { FlyerExtractConfidence } from '../eventExtractor/flyerIaGeminiConfidence';

/** Data YYYY-MM-DD confiável para ingestão (inclui cabeçalho de seção do flyer e sequência). */
export function isTrustedFlyerExtractedDate(input: {
  dateYmd: string;
  geminiConfidence?: FlyerExtractConfidence;
  dateInPast?: boolean;
}): boolean {
  const dateYmd = input.dateYmd.trim();
  if (!isValidYmd(dateYmd) || input.dateInPast) {
    return false;
  }
  return input.geminiConfidence === 'high';
}