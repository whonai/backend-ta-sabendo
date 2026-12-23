import { isPlausibleEventArtistName } from './eventArtistNameQuality';
import { sanitizeArtistsList } from './sanitizeArtistsList';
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
  const sanitized = sanitizeArtistsList(artistsRaw);
  const parsed = sanitized
    .map((name) => normalizeArtistName(name))
    .filter((name) => name && isPlausibleEventArtistName(name));

  if (parsed.length === 0) {
    const legacySanitized = sanitizeArtistsList(legacyArtistRaw);
    if (legacySanitized.length === 1) {
      const legacy = normalizeArtistName(legacySanitized[0]!);
      if (legacy && isPlausibleEventArtistName(legacy)) return [legacy];
    }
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