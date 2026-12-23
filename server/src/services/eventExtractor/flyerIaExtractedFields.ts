import type { FlyerExtractConfidence } from './flyerIaGeminiConfidence';
import type { FlyerExtractFieldProvenance } from './flyerFieldProvenance';
import type { FlyerLocationCandidate } from '../geo/eventGeoTypes';

export type GeminiFlyerExtractedFields = {
  title: string;
  /** Line-up / contexto do cartaz quando há várias atrações na mesma sessão. */
  description?: string;
  artists: string[];
  category: string;
  date: string;
  startTime: string;
  venueName: string;
  neighborhood: string;
  city: string;
  state: string;
  suggestedAddress: string;
  isOnline: boolean;
  price: string;
  isFree: boolean;
  /** Data inferida a partir de dia da semana / texto (revisar na fila). */
  dateInferred?: boolean;
  /** Data calculada já passou — não publicar sem revisão. */
  dateInPast?: boolean;
  /** Título montado por heurística (grade/agenda densa) — revisar na fila. */
  titleInferred?: boolean;
  /** Confiança analítica do Gemini sobre o bloco extraído. */
  confidence?: FlyerExtractConfidence;
  /** Justificativa curta em português (admin / logs). */
  reviewReason?: string;
  /** Horário não legível no material — não inventar default. */
  startTimeMissing?: boolean;
  /** Proveniência por campo (literal vs inferido vs ausente). */
  fieldProvenance?: FlyerExtractFieldProvenance;
  /** Consultas Gemini para cascata de geocode (Flyer IA). */
  locationCandidates?: FlyerLocationCandidate[];
  /** Texto bruto de local antes da normalização (curadoria). */
  addressRaw?: string;
};