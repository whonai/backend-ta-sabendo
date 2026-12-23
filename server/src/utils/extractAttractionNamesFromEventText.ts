import { extractAttractionNamesFromEventTitle } from './extractAttractionFromEventTitle';
import {
  EVENT_ARTIST_SECTION_LABEL_GLOBAL_RE,
  EVENT_ARTIST_SECTION_LABEL_RE,
} from './eventArtistNameQuality';
import { sanitizeArtistsList } from './sanitizeArtistsList';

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
  return sanitizeArtistsList(trimmed);
}

/** Bloco explícito de atrações (ex.: caixa HTML do ClickFeira) — só nomes claros. */
export function extractAttractionNamesFromExplicitAttractionBlock(block: string): string[] {
  const text = block.trim();
  if (!text) return [];

  const fromLabeledSections = extractAttractionNamesFromEventDescription(text);
  if (fromLabeledSections.length) {
    return sanitizeArtistsList(fromLabeledSections);
  }

  const lines = text.split(/\r?\n/).map((line) => line.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const lineChunks = lines.length > 1 ? lines : [text.replace(/\s+/g, ' ').trim()];

  const collected: string[] = [];
  for (const chunk of lineChunks) {
    collected.push(...splitAttractionBlob(chunk));
  }
  return sanitizeArtistsList(dedupeAttractionNames(collected));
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

/**
 * Artistas do título (heurísticas conservadoras) + trechos rotulados na descrição
 * («Line-up:», «Atrações:», «Bandas:», «Shows com:»). Não infere de texto genérico.
 */
export function extractAttractionNamesFromEventTitleAndDescription(
  title: string,
  description?: string
): string[] {
  const fromTitle = extractAttractionNamesFromEventTitle(title);
  const fromDescription = extractAttractionNamesFromEventDescription(description || '');
  return sanitizeArtistsList(dedupeAttractionNames([...fromTitle, ...fromDescription]));
}