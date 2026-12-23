import { extractAttractionNamesFromEventTitle } from './extractAttractionFromEventTitle';
import {
  EVENT_ARTIST_SECTION_LABEL_GLOBAL_RE,
  EVENT_ARTIST_SECTION_LABEL_RE,
  isPlausibleEventArtistName,
} from './eventArtistNameQuality';
import { sanitizeArtistsList } from './sanitizeArtistsList';

const SPACED_PLUS_SPLIT_RE = /\s+\+\s+/;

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

  if (isPlausibleEventArtistName(trimmed)) return [trimmed];
  return [];
}

function extractAttractionNamesFromEventDescription(description: string): string[] {
  const text = description.trim();
  if (!text) return [];

  const collected: string[] = [];

  for (const match of text.matchAll(EVENT_ARTIST_SECTION_LABEL_GLOBAL_RE)) {
    const blob = match[1]?.trim();
    if (blob) collected.push(...splitAttractionBlob(blob));
  }

  for (const line of text.split(/\r?\n/)) {
    const trimmedLine = line.trim();
    if (!trimmedLine) continue;
    const inlineLabel = trimmedLine.match(EVENT_ARTIST_SECTION_LABEL_RE);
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
  return sanitizeArtistsList(dedupeAttractionNames([...fromTitle, ...fromDescription]));
}