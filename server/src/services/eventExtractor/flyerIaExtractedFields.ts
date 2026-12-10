export type GeminiFlyerExtractedFields = {
  title: string;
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
};