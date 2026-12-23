import { isPlausibleEventArtistName } from './eventArtistNameQuality';
import { formatEventTitle } from './sanitizePublicEventText';

function normalizeArtistName(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  return formatEventTitle(trimmed);
}

function dedupeArtistNames(names: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const name of names) {
    const key = name.toLocaleLowerCase('pt-BR');
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(name);
  }
  return out;
}

/** Normaliza nomes vindos de string[], valor solto ou campo legado `artist`. */
export function normalizeEventArtistsFromValues(
  artistsRaw: unknown,
  legacyArtistRaw?: unknown
): string[] | undefined {
  const parsed: string[] = [];

  if (Array.isArray(artistsRaw)) {
    for (const entry of artistsRaw) {
      if (entry == null) continue;
      const normalized = normalizeArtistName(String(entry));
      if (normalized && isPlausibleEventArtistName(normalized)) parsed.push(normalized);
    }
  } else if (typeof artistsRaw === 'string' && artistsRaw.trim()) {
    for (const part of artistsRaw.split(/[,;|/•]+/)) {
      const normalized = normalizeArtistName(part);
      if (normalized && isPlausibleEventArtistName(normalized)) parsed.push(normalized);
    }
  }

  if (parsed.length === 0) {
    const legacy =
      legacyArtistRaw != null && String(legacyArtistRaw).trim()
        ? normalizeArtistName(String(legacyArtistRaw))
        : '';
    if (legacy && isPlausibleEventArtistName(legacy)) return [legacy];
    return undefined;
  }

  const deduped = dedupeArtistNames(parsed);
  return deduped.length ? deduped : undefined;
}

export function normalizeEventArtistsFromDocument(
  raw: Record<string, unknown>
): string[] | undefined {
  return normalizeEventArtistsFromValues(raw.artists, raw.artist);
}