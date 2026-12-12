/** Espaço público nomeado (praça, largo, parque…) — pin sem número de porta ainda é local válido. */

const OPEN_SPACE_VENUE_RE =
  /\b(largo|pra[cç]a|parque|alameda|jardim|bosque|coreto|mirante|quintas?)\b/i;

const GENERIC_VENUE_RE = /^(local a confirmar|centro|online)$/i;

export function isFlyerNamedOpenSpaceVenue(venueName: string): boolean {
  const v = venueName.trim();
  if (v.length < 4 || GENERIC_VENUE_RE.test(v)) {
    return false;
  }
  return OPEN_SPACE_VENUE_RE.test(v);
}