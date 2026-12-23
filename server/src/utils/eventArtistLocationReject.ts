function normalizeLocationKey(value: string): string {
  return value
    .trim()
    .toLocaleLowerCase('pt-BR')
    .replace(/\s+/g, ' ')
    .replace(/[.,;:]+$/g, '');
}

/** Descarta nomes que coincidem com local/venue/bairro já conhecidos do evento. */
export function isArtistNameMatchingKnownEventLocation(
  artistName: string,
  context?: {
    venueName?: string | null;
    neighborhood?: string | null;
  }
): boolean {
  const artistKey = normalizeLocationKey(artistName);
  if (!artistKey || artistKey.length < 3) return false;

  const locationCandidates = [context?.venueName, context?.neighborhood]
    .filter((value): value is string => typeof value === 'string' && value.trim().length > 0)
    .map(normalizeLocationKey)
    .filter(Boolean);

  for (const locationKey of locationCandidates) {
    if (artistKey === locationKey) return true;
    if (locationKey.length >= 5 && locationKey.includes(artistKey)) return true;
    if (artistKey.length >= 5 && artistKey.includes(locationKey)) return true;
  }

  return false;
}