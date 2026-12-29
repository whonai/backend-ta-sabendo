import {
  isDeterministicJunkArtistToken,
  MAX_SANITIZED_ARTIST_NAME_CHARS,
  MAX_SANITIZED_ARTIST_NAME_WORDS,
} from './deterministicArtistTokenReject';

const HTML_ENTITY_JUNK_RE = /^(?:nbsp|amp|quot|apos|lt|gt|ndash|mdash|bull|hellip|copy|reg|trade)$/iu;

const NON_ARTIST_TOPIC_LABEL_RE =
  /^(?:observa[cç][õo]es?|informa[cç][õo]es?|avisos?|importante|aten[cç][aã]o|regras?|pol[ií]tica|classifica[cç][aã]o|idade\s+m[ií]nima|documento|acesso|estacionamento|card[aá]pio|sobre\s+o\s+evento|detalhes|descri[cç][aã]o(?:\s+do\s+evento)?|music\s+by|line\s*up|atra[cç][õo]es)\b/iu;

const ARTIST_PROSE_MARKERS_RE =
  /\b(não\s+(?:é|será|serao)\s+permitid|proibid|é\s+obrigat[oó]ri|trazer\s+documento|menores\s+de|classifica[cç][aã]o\s+indicativa|link\s+na\s+bio|chama\s+no\s+direct|chame\s+seus\s+amigos|no\s+comando\s+do\s+som|energia\s+no\s+alto|pista\s+cheia|noite\s+inesquec[ií]vel|imperd[ií]vel|muita\s+m[uú]sica|ingressos?\s+(?:à\s+venda|pelo|via|no\s+sympla|esgotados?|limitados?)|\blote[s]?\b|estacionamento|open\s+food|open\s+bar|chegue\s+cedo|porte\s+de|vetado|vedad[ao]|sujeito\s+a|abertura\s+(?:dos?\s+)?port[oõ]es?|abertura\s+do\s+evento|censura|observa[cç][aã]o|aten[cç][aã]o|apresenta|convida|garanta|compre|venha|confira|in[ií]cio|encerr[ao])\b/iu;

const MAX_ARTIST_NAME_WORDS = MAX_SANITIZED_ARTIST_NAME_WORDS;
const MAX_ARTIST_NAME_CHARS = MAX_SANITIZED_ARTIST_NAME_CHARS;

const EVENT_ARTIST_SECTION_LABEL_BODY =
  'atra[cç][õo]es?|line-?\\s*up|artistas?|bandas?|shows\\s*:|shows?\\s+com|com|composi[cç][aã]o';

/** Rótulos que indicam line-up real — exclui «show:» genérico (singular sem lineup). */
export const EVENT_ARTIST_SECTION_LABEL_RE = new RegExp(
  `^(?:${EVENT_ARTIST_SECTION_LABEL_BODY})\\s*[:–\\-]\\s*(.+)$`,
  'iu'
);

export const EVENT_ARTIST_SECTION_LABEL_GLOBAL_RE = new RegExp(
  `(?:^|[\\n•·]|\\s)\\s*(?:${EVENT_ARTIST_SECTION_LABEL_BODY})\\s*[:–\\-]\\s*(.+?)(?=$|[\\n•·]|(?:\\s{2,}))`,
  'giu'
);

export function isPlausibleEventArtistName(raw: string): boolean {
  const trimmed = raw.replace(/\s+/g, ' ').trim();
  if (trimmed.length < 2 || trimmed.length > MAX_ARTIST_NAME_CHARS) return false;
  if (HTML_ENTITY_JUNK_RE.test(trimmed)) return false;
  if (isDeterministicJunkArtistToken(trimmed)) return false;
  if (NON_ARTIST_TOPIC_LABEL_RE.test(trimmed)) return false;
  if (ARTIST_PROSE_MARKERS_RE.test(trimmed)) return false;

  const words = trimmed.split(/\s+/);
  if (words.length > MAX_ARTIST_NAME_WORDS) return false;
  if (/[.!?]\s/.test(trimmed)) return false;
  if (trimmed.endsWith('.') && words.length > 4) return false;

  return true;
}

export function filterPlausibleEventArtistNames(names: string[]): string[] {
  return names.filter((name) => isPlausibleEventArtistName(name));
}
