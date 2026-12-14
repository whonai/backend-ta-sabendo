/** Espelho da lógica do app (`eventTitleDescriptiveAttractions.ts`) para ingestão Sympla/Sesc. */

const MIN_ATTRACTION_NAME_LENGTH = 2;

const FORMAT_PREFIX_WITH_CONNECTOR_RE =
  /^(?<format>roda\s+de\s+samba|samba\s+de\s+roda|show|live|dj\s+set|set\s+de\s+dj|apresenta[cç][aã]o|sarau|pe[cç]a|espet[aá]culo|festa|noite\s+de|dia\s+de|baile|pocket\s+show|ac[uú]stico|encontro\s+com)\s+(?:do|da|de|dos|das|com|o|a)\s+(?<attraction>.+)$/iu;

const TRAILING_ENTITY_ATTRACTION_RE =
  /\s+((?:grupo|banda|dj|djs|mc|mcs|orquestra|trio|quarteto|bloco|coral|coletivo|cantor|cantora|singer)\s+.+)$/iu;

const TITLE_SHOW_COM_SUFFIX_RE = /\b(?:com|c\/|feat\.?|featuring|apresenta)\s+(.+)$/iu;

const GENERIC_ATTRACTION_BLOCKLIST = new Set([
  'música',
  'musica',
  'arte',
  'cultura',
  'gastronomia',
  'diversão',
  'diversao',
  'todos',
  'você',
  'voce',
  'ingressos',
  'entrada',
  'gratuito',
  'evento',
]);

function normalizeAttractionKey(name: string): string {
  return name.trim().toLocaleLowerCase('pt-BR').replace(/\s+/g, ' ');
}

function isBlockedAttractionCandidate(name: string): boolean {
  const key = normalizeAttractionKey(name);
  if (key.length < MIN_ATTRACTION_NAME_LENGTH) return true;
  if (GENERIC_ATTRACTION_BLOCKLIST.has(key)) return true;
  if (/^(e|ou|com|no|na|em)\b/u.test(key)) return true;
  return false;
}

function cleanAttractionCandidate(raw: string): string | null {
  const name = raw
    .replace(/\s*\([^)]*\)\s*$/g, '')
    .replace(/[|–—-]+$/g, '')
    .trim();
  if (isBlockedAttractionCandidate(name)) return null;
  return name;
}

function attractionDiffersFromTitle(candidate: string, fullTitle: string): boolean {
  const candidateKey = normalizeAttractionKey(candidate);
  const titleKey = normalizeAttractionKey(fullTitle);
  if (!candidateKey || candidateKey === titleKey) return false;
  if (titleKey.includes(candidateKey) && candidateKey.length < titleKey.length * 0.85) {
    return true;
  }
  return candidateKey !== titleKey;
}

function parseDescriptiveTitleAttractions(title: string): string[] {
  const trimmed = title.trim();
  if (!trimmed) return [];

  const formatMatch = trimmed.match(FORMAT_PREFIX_WITH_CONNECTOR_RE);
  const fromFormat = formatMatch?.groups?.attraction ?? formatMatch?.[2];
  if (fromFormat) {
    const attraction = cleanAttractionCandidate(fromFormat);
    if (attraction && attractionDiffersFromTitle(attraction, trimmed)) {
      return [attraction];
    }
  }

  const trailingMatch = trimmed.match(TRAILING_ENTITY_ATTRACTION_RE);
  if (trailingMatch?.[1]) {
    const attraction = cleanAttractionCandidate(trailingMatch[1]);
    if (attraction && attractionDiffersFromTitle(attraction, trimmed)) {
      return [attraction];
    }
  }

  const comMatch = trimmed.match(TITLE_SHOW_COM_SUFFIX_RE);
  if (comMatch?.[1]) {
    const attraction = cleanAttractionCandidate(comMatch[1]);
    if (attraction && attractionDiffersFromTitle(attraction, trimmed)) {
      return [attraction];
    }
  }

  return [];
}

/** Nomes limpos inferidos do título (sem repetir o título inteiro). */
export function extractAttractionNamesFromEventTitle(title: string): string[] {
  return parseDescriptiveTitleAttractions(title);
}