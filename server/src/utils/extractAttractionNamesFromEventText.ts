import { extractAttractionNamesFromEventTitle } from './extractAttractionFromEventTitle';

const SPACED_PLUS_SPLIT_RE = /\s+\+\s+/;

const LABELED_ATTRACTION_RE =
  /(?:^|[\n•·]|\s)\s*(?:atra[cç][õo]es?|line-?\s*up|shows?|artistas?|composi[cç][aã]o|programa[cç][aã]o)\s*[:–\-]\s*(.+?)(?=$|[\n•·]|(?:\s{2,}))/giu;

function normalizeAttractionKey(name: string): string {
  return name.trim().toLocaleLowerCase('pt-BR').replace(/\s+/g, ' ');
}

function dedupeAttractionNames(names: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of names) {
    const name = raw.trim();
    if (name.length < 2) continue;
    const key = normalizeAttractionKey(name);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(name);
  }
  return out;
}

function splitAttractionBlob(blob: string): string[] {
  const trimmed = blob.replace(/\s+/g, ' ').trim();
  if (!trimmed) return [];

  if (SPACED_PLUS_SPLIT_RE.test(trimmed)) {
    return trimmed
      .split(SPACED_PLUS_SPLIT_RE)
      .map((part) => part.trim())
      .filter((part) => part.length >= 2);
  }

  if (/[,;|/•]/.test(trimmed)) {
    return trimmed
      .split(/[,;|/•]+/)
      .map((part) => part.trim())
      .filter((part) => part.length >= 2);
  }

  const fromTitleHeuristic = extractAttractionNamesFromEventTitle(trimmed);
  if (fromTitleHeuristic.length) return fromTitleHeuristic;

  if (trimmed.length >= 2 && trimmed.length <= 160) return [trimmed];
  return [];
}

function extractAttractionNamesFromEventDescription(description: string): string[] {
  const text = description.trim();
  if (!text) return [];

  const collected: string[] = [];

  for (const match of text.matchAll(LABELED_ATTRACTION_RE)) {
    const blob = match[1]?.trim();
    if (blob) collected.push(...splitAttractionBlob(blob));
  }

  for (const line of text.split(/\r?\n/)) {
    const trimmedLine = line.trim();
    if (!trimmedLine) continue;
    collected.push(...extractAttractionNamesFromEventTitle(trimmedLine));
    const inlineLabel = trimmedLine.match(
      /^(?:atra[cç][õo]es?|line-?\s*up|shows?|artistas?)\s*[:–\-]\s*(.+)$/iu
    );
    if (inlineLabel?.[1]) {
      collected.push(...splitAttractionBlob(inlineLabel[1]));
    }
  }

  return dedupeAttractionNames(collected);
}

/** Une heurísticas de título e blocos rotulados na descrição (line-up / atrações). */
export function extractAttractionNamesFromEventTitleAndDescription(
  title: string,
  description?: string
): string[] {
  const fromTitle = extractAttractionNamesFromEventTitle(title);
  const fromDescription = extractAttractionNamesFromEventDescription(description || '');
  return dedupeAttractionNames([...fromTitle, ...fromDescription]);
}