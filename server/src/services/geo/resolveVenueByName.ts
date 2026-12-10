import VenueModel from '../../models/venue';

export type ResolvedVenueMatch = {
  id: string;
  name: string;
  address: string;
  neighborhood: string;
  lat: number;
  lng: number;
  municipalityIbgeId?: string;
  municipalityName?: string;
  municipalityUf?: string;
  matchKind: 'exact' | 'contains';
};

function normalizeForMatch(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/\s+/g, ' ');
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Busca estabelecimento cadastrado pelo nome (MongoDB venues).
 * Prioriza match exato normalizado; depois substring no nome.
 */
export async function lookupVenueByName(
  venueName: string,
  cityHint?: string
): Promise<ResolvedVenueMatch | null> {
  const raw = (venueName || '').trim();
  if (raw.length < 2 || /^local a confirmar$/i.test(raw) || /^online$/i.test(raw)) {
    return null;
  }

  const normalizedQuery = normalizeForMatch(raw);
  const cityNorm = cityHint ? normalizeForMatch(cityHint) : '';

  const pattern = escapeRegex(raw).replace(/\s+/g, '\\s+');
  const candidates = (await VenueModel.find({
    name: { $regex: pattern, $options: 'i' },
  })
    .limit(12)
    .lean()) as Array<Record<string, unknown>>;

  if (candidates.length === 0) {
    return null;
  }

  type Scored = { row: Record<string, unknown>; score: number; kind: 'exact' | 'contains' };
  const scored: Scored[] = [];

  for (const row of candidates) {
    const name = String(row.name || '').trim();
    if (!name) continue;
    const nameNorm = normalizeForMatch(name);
    let score = 0;
    let kind: 'exact' | 'contains' = 'contains';

    if (nameNorm === normalizedQuery) {
      score += 100;
      kind = 'exact';
    } else if (nameNorm.includes(normalizedQuery) || normalizedQuery.includes(nameNorm)) {
      score += 60;
    } else {
      continue;
    }

    const muni = String(row.municipalityName || '').trim();
    if (cityNorm && muni && normalizeForMatch(muni).includes(cityNorm)) {
      score += 15;
    }
    if (row.coordinates && typeof row.coordinates === 'object') {
      const lat = Number((row.coordinates as { lat?: number }).lat);
      const lng = Number((row.coordinates as { lng?: number }).lng);
      if (Number.isFinite(lat) && Number.isFinite(lng)) {
        score += 10;
      }
    }
    if (String(row.address || '').trim().length >= 6) {
      score += 5;
    }

    scored.push({ row, score, kind });
  }

  if (scored.length === 0) {
    return null;
  }

  scored.sort((a, b) => b.score - a.score);
  const best = scored[0]!;
  const coords = best.row.coordinates as { lat?: number; lng?: number } | undefined;
  const lat = Number(coords?.lat);
  const lng = Number(coords?.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return null;
  }

  return {
    id: String(best.row.id || ''),
    name: String(best.row.name || raw),
    address: String(best.row.address || ''),
    neighborhood: String(best.row.neighborhood || ''),
    lat,
    lng,
    municipalityIbgeId: best.row.municipalityIbgeId as string | undefined,
    municipalityName: best.row.municipalityName as string | undefined,
    municipalityUf: best.row.municipalityUf as string | undefined,
    matchKind: best.kind,
  };
}