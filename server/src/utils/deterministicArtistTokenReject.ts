/** Pós-filtro determinístico de `artists[]` — remove lixo de endereço, URL, horário e metadados. */

const URL_DOMAIN_MARKERS_RE =
  /https?:|www\.|\.com\b|\.br\b|instagram|site:/i;

const ADDRESS_STREET_MARKERS_RE = /\b(?:rua|av\.|avenida|shopping|cep)\b/i;

const ADDRESS_LOCATION_PHRASE_RE =
  /\b(?:feira\s+de\s+santana|caminho\s+das\s+[aá]rvores)\b/i;

const CITY_NAME_ONLY_RE = /^(?:salvador|bahia)(?:\s*[-/]\s*ba)?\.?$/iu;

const SCHEDULE_DAY_MARKERS_RE =
  /\b(?:segunda|ter[cç]a|quarta|quinta|sexta|s[aá]bado|domingo)\b|\bdas\s+|\b[aà]s\s+|\d+h\b/i;

const INGEST_METADATA_MARKERS_RE =
  /(?:realiza[cç][aã]o:|produ[cç][aã]o(?:\s+executiva)?:|patroc[ií]nio|patrocinador(?:es)?:|ingressos?:|\blote[s]?\b|\bvip\b|gratuito|0800|pagante|sympla|ingresse|ticketmaster|blacktag)/i;

const ONLY_NUMBERS_OR_PUNCTUATION_RE = /^[\d\s.,;:+\-/•|&]+$/u;

export const MAX_SANITIZED_ARTIST_NAME_WORDS = 4;

export function isDeterministicJunkArtistToken(raw: string): boolean {
  const trimmed = raw.replace(/\s+/g, ' ').trim();
  if (trimmed.length < 2) return true;
  if (URL_DOMAIN_MARKERS_RE.test(trimmed)) return true;
  if (ADDRESS_STREET_MARKERS_RE.test(trimmed)) return true;
  if (ADDRESS_LOCATION_PHRASE_RE.test(trimmed)) return true;
  if (CITY_NAME_ONLY_RE.test(trimmed)) return true;
  if (SCHEDULE_DAY_MARKERS_RE.test(trimmed)) return true;
  if (INGEST_METADATA_MARKERS_RE.test(trimmed)) return true;
  if (ONLY_NUMBERS_OR_PUNCTUATION_RE.test(trimmed)) return true;
  if (trimmed.split(/\s+/).length > MAX_SANITIZED_ARTIST_NAME_WORDS) return true;
  return false;
}