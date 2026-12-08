const EVENT_PRICE_GRATIS_ONLY_RE = /^gr[aá]tis$/i;

/** Rótulo de preço para API e persistência — “Grátis” vira “Gratuito”. */
export function normalizeEventPriceLabel(price: string | undefined | null): string {
  const trimmed = String(price ?? '').trim();
  if (!trimmed) return 'Gratuito';
  if (EVENT_PRICE_GRATIS_ONLY_RE.test(trimmed)) return 'Gratuito';
  return trimmed;
}