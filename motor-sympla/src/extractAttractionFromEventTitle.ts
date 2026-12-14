/** Mesma heurística do app/backend — ingestão Sympla sem depender do pacote server. */

const FORMAT_PREFIX_WITH_CONNECTOR_RE =
  /^(?<format>roda\s+de\s+samba|samba\s+de\s+roda|show|live|dj\s+set|set\s+de\s+dj|apresenta[cç][aã]o|sarau|pe[cç]a|espet[aá]culo|festa|noite\s+de|dia\s+de|baile|pocket\s+show|ac[uú]stico|encontro\s+com)\s+(?:do|da|de|dos|das|com|o|a)\s+(?<attraction>.+)$/iu;

const TRAILING_ENTITY_ATTRACTION_RE =
  /\s+((?:grupo|banda|dj|djs|mc|mcs|orquestra|trio|quarteto|bloco|coral|coletivo)\s+.+)$/iu;

const TITLE_SHOW_COM_SUFFIX_RE = /\b(?:com|c\/|feat\.?|featuring|apresenta)\s+(.+)$/iu;

function normalizeKey(name: string): string {
  return name.trim().toLocaleLowerCase('pt-BR').replace(/\s+/g, ' ');
}

function cleanCandidate(raw: string): string | null {
  const name = raw.replace(/\s*\([^)]*\)\s*$/g, '').trim();
  if (name.length < 2) return null;
  return name;
}

function differs(candidate: string, title: string): boolean {
  return normalizeKey(candidate) !== normalizeKey(title);
}

export function extractAttractionNamesFromEventTitle(title: string): string[] {
  const trimmed = title.trim();
  if (!trimmed) return [];

  const formatMatch = trimmed.match(FORMAT_PREFIX_WITH_CONNECTOR_RE);
  const fromFormat = formatMatch?.groups?.attraction;
  if (fromFormat) {
    const name = cleanCandidate(fromFormat);
    if (name && differs(name, trimmed)) return [name];
  }

  const trailingMatch = trimmed.match(TRAILING_ENTITY_ATTRACTION_RE);
  if (trailingMatch?.[1]) {
    const name = cleanCandidate(trailingMatch[1]);
    if (name && differs(name, trimmed)) return [name];
  }

  const comMatch = trimmed.match(TITLE_SHOW_COM_SUFFIX_RE);
  if (comMatch?.[1]) {
    const name = cleanCandidate(comMatch[1]);
    if (name && differs(name, trimmed)) return [name];
  }

  return [];
}