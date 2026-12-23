import { isPlausibleEventArtistName } from './eventArtistNameQuality';
import { isArtistNameMatchingKnownEventLocation } from './eventArtistLocationReject';
import { sanitizeArtistsList } from './sanitizeArtistsList';
import { formatEventTitle } from './sanitizePublicEventText';

export type NormalizeEventArtistsContext = {
  venueName?: string | null;
  neighborhood?: string | null;
};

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

function passesArtistContextFilters(name: string, context?: NormalizeEventArtistsContext): boolean {
  if (!isPlausibleEventArtistName(name)) return false;
  if (isArtistNameMatchingKnownEventLocation(name, context)) return false;
  return true;
}

/** Normaliza nomes vindos de string[], valor solto ou campo legado `artist`. */
export function normalizeEventArtistsFromValues(
  artistsRaw: unknown,
  legacyArtistRaw?: unknown,
  context?: NormalizeEventArtistsContext
): string[] | undefined {
  const sanitized = sanitizeArtistsList(artistsRaw);
  const parsed = sanitized
    .map((name) => normalizeArtistName(name))
    .filter((name) => name && passesArtistContextFilters(name, context));

  if (parsed.length === 0) {
    const legacySanitized = sanitizeArtistsList(legacyArtistRaw);
    if (legacySanitized.length === 1) {
      const legacy = normalizeArtistName(legacySanitized[0]!);
      if (legacy && passesArtistContextFilters(legacy, context)) return [legacy];
    }
    return undefined;
  }

  const deduped = dedupeArtistNames(parsed);
  return deduped.length ? deduped : undefined;
}

export function normalizeEventArtistsFromDocument(
  raw: Record<string, unknown>
): string[] | undefined {
  return normalizeEventArtistsFromValues(raw.artists, raw.artist, {
    venueName: typeof raw.venueName === 'string' ? raw.venueName : undefined,
    neighborhood: typeof raw.neighborhood === 'string' ? raw.neighborhood : undefined,
  });
}