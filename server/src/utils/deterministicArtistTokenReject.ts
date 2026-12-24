/** Pós-filtro determinístico de `artists[]` — remove lixo de endereço, URL, horário e metadados. */

const URL_DOMAIN_MARKERS_RE =
  /https?:|www\.|\.com\b|\.br\b|instagram|site:/i;

const ADDRESS_STREET_MARKERS_RE = /\b(?:rua|av\.|avenida|shopping|cep|bairro)\b/i;

const ADDRESS_LOCATION_PHRASE_RE =
  /\b(?:feira\s+de\s+santana|caminho\s+das\s+[aá]rvores|pelourinho|barra|ondina|pituba|itaipava)\b/i;

const CITY_OR_STATE_ONLY_RE =
  /^(?:salvador|bahia|feira(?:\s+de\s+santana)?|rio(?:\s+de\s+janeiro)?|s[aã]o\s+paulo)(?:\s*[-/]\s*(?:ba|rj|sp|br))?\.?$/iu;

const SCHEDULE_DAY_MARKERS_RE =
  /\b(?:segunda|ter[cç]a|quarta|quinta|sexta|s[aá]bado|domingo)\b|\bdas\s+|\b[aà]s\s+|\d+h\b/i;

const INGEST_METADATA_MARKERS_RE =
  /(?:realiza[cç][aã]o|produ[cç][aã]o(?:\s+executiva)?|patroc[ií]nio|patrocinador(?:es)?|ingressos?|passaporte|\blote[s]?\b|\bvip\b|\bpista\b|frontstage|camarote|\bmesa\b|abad[aá]|open\s+food|open\s+bar|classifica[cç][aã]o|censura|hor[aá]rio|port[oõ]es|\blocal\b|endere[cç]o|servi[cç]o|\bapoio\b|vendas|balc[aã]o|sympla|ingresse|bilheteria|ticketmaster|blacktag|gratuito|0800|pagante)/i;

const PROMO_VERB_MARKERS_RE =
  /\b(?:apresenta|convida|garanta|compre|venha|confira|abertura|in[ií]cio|encerr[ao]|proibid|obrigat[oó]ri)\b/iu;

/** Verbos/temas de sinopse que às vezes viram «artistas» após split na descrição. */
const SINOPSE_PROSE_MARKERS_RE =
  /\b(?:interpretar[aá]|repert[oó]rio|banda\s+residente|residente\s+do\s+projeto|convidad[oa]s?)\b/iu;

const STANDALONE_DESCRIPTION_ADJECTIVE_RE =
  /^(?:suingad[oa]|vibrante|aut[êe]ntic[oa]|inesquec[ií]vel|imperd[ií]vel|inesperad[oa])\.?$/iu;

const STANDALONE_GENERIC_EVENT_TERM_RE =
  /^(?:r[eé]veillon|reveillon|carnaval|festival|edi[cç][aã]o|anivers[aá]rio|ensaio|after|festa|show|baile|tour|turn[eê])\.?$/iu;

const ONLY_NUMBERS_OR_PUNCTUATION_RE = /^[\d\s.,;:+\-/•|&]+$/u;

export const MAX_SANITIZED_ARTIST_NAME_WORDS = 4;
export const MAX_SANITIZED_ARTIST_NAME_CHARS = 45;

function isShoutingDescriptionPhrase(trimmed: string): boolean {
  const letters = trimmed.match(/[A-Za-zÀ-ÿ]/gu);
  if (!letters || letters.length < 10) return false;
  const allUpper = letters.every((ch) => ch === ch.toLocaleUpperCase('pt-BR'));
  if (!allUpper) return false;
  const words = trimmed.split(/\s+/).filter(Boolean);
  if (words.length < 3) return false;
  if (/^(?:DJ|MC)\s+/i.test(trimmed)) return false;
  return true;
}

export function isDeterministicJunkArtistToken(raw: string): boolean {
  const trimmed = raw.replace(/\s+/g, ' ').trim();
  if (trimmed.length < 2) return true;
  if (trimmed.length > MAX_SANITIZED_ARTIST_NAME_CHARS) return true;
  if (URL_DOMAIN_MARKERS_RE.test(trimmed)) return true;
  if (ADDRESS_STREET_MARKERS_RE.test(trimmed)) return true;
  if (ADDRESS_LOCATION_PHRASE_RE.test(trimmed)) return true;
  if (CITY_OR_STATE_ONLY_RE.test(trimmed)) return true;
  if (SCHEDULE_DAY_MARKERS_RE.test(trimmed)) return true;
  if (INGEST_METADATA_MARKERS_RE.test(trimmed)) return true;
  if (PROMO_VERB_MARKERS_RE.test(trimmed)) return true;
  if (SINOPSE_PROSE_MARKERS_RE.test(trimmed)) return true;
  if (STANDALONE_DESCRIPTION_ADJECTIVE_RE.test(trimmed)) return true;
  if (STANDALONE_GENERIC_EVENT_TERM_RE.test(trimmed)) return true;
  if (isShoutingDescriptionPhrase(trimmed)) return true;
  if (ONLY_NUMBERS_OR_PUNCTUATION_RE.test(trimmed)) return true;
  if (trimmed.split(/\s+/).length > MAX_SANITIZED_ARTIST_NAME_WORDS) return true;
  return false;
}