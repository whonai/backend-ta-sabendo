/** Coordenadas em links comuns (Google Maps, etc.) — pista 3. */

export function parseCoordinatesFromExternalUrl(
  url: string
): { lat: number; lng: number } | null {
  const raw = url.trim();
  if (!raw) return null;

  let parsed: URL;
  try {
    parsed = new URL(raw.startsWith('http') ? raw : `https://${raw}`);
  } catch {
    return null;
  }

  const atMatch = parsed.pathname.match(/@(-?\d+\.?\d*),(-?\d+\.?\d*)/);
  if (atMatch) {
    const lat = Number(atMatch[1]);
    const lng = Number(atMatch[2]);
    if (Number.isFinite(lat) && Number.isFinite(lng)) return { lat, lng };
  }

  const q = parsed.searchParams.get('q') || parsed.searchParams.get('query');
  if (q) {
    const pair = q.match(/^(-?\d+\.?\d*),\s*(-?\d+\.?\d*)$/);
    if (pair) {
      const lat = Number(pair[1]);
      const lng = Number(pair[2]);
      if (Number.isFinite(lat) && Number.isFinite(lng)) return { lat, lng };
    }
  }

  return null;
}

export function geocodeQueryFromBioLink(url: string, venueName: string): string {
  const raw = url.trim();
  if (!raw) return venueName;
  try {
    const parsed = new URL(raw.startsWith('http') ? raw : `https://${raw}`);
    const host = parsed.hostname.replace(/^www\./, '');
    const pathBits = parsed.pathname.split('/').filter(Boolean).slice(-2).join(' ');
    return [venueName, pathBits, host].filter(Boolean).join(' ').trim();
  } catch {
    return [venueName, raw].filter(Boolean).join(' ').trim();
  }
}