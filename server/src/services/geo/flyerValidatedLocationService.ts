import { v4 as uuidv4 } from 'uuid';
import ValidatedVenueLocationModel from '../../models/validatedVenueLocation';

export type ValidatedVenueLocationMatch = {
  id: string;
  canonicalName: string;
  address: string;
  neighborhood: string;
  municipalityName: string;
  municipalityUf: string;
  municipalityIbgeId?: string;
  lat: number;
  lng: number;
  venueId?: string;
  matchKind: 'canonical' | 'alias';
};

export function normalizeVenueNameForMemory(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function pushAlias(aliases: string[], value: string): string[] {
  const norm = normalizeVenueNameForMemory(value);
  if (norm.length < 2) return aliases;
  if (aliases.includes(norm)) return aliases;
  return [...aliases, norm];
}

function coordsFromDoc(row: Record<string, unknown>): { lat: number; lng: number } | null {
  const coords = row.coordinates as { lat?: number; lng?: number } | undefined;
  const lat = Number(coords?.lat);
  const lng = Number(coords?.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return { lat, lng };
}

export async function lookupValidatedVenueLocation(input: {
  venueName: string;
  municipalityName?: string;
}): Promise<ValidatedVenueLocationMatch | null> {
  const raw = (input.venueName || '').trim();
  if (raw.length < 2 || /^local a confirmar$/i.test(raw) || /^online$/i.test(raw)) {
    return null;
  }

  const normalizedQuery = normalizeVenueNameForMemory(raw);
  const cityNorm = input.municipalityName
    ? normalizeVenueNameForMemory(input.municipalityName)
    : '';

  const rows = (await ValidatedVenueLocationModel.find({
    $or: [{ normalizedName: normalizedQuery }, { aliases: normalizedQuery }],
  })
    .limit(8)
    .lean()) as Array<Record<string, unknown>>;

  if (rows.length === 0) return null;

  type Scored = { row: Record<string, unknown>; score: number; kind: 'canonical' | 'alias' };
  const scored: Scored[] = [];

  for (const row of rows) {
    const canonical = String(row.canonicalName || '').trim();
    const normCanonical = String(row.normalizedName || normalizeVenueNameForMemory(canonical));
    const aliasList = Array.isArray(row.aliases)
      ? row.aliases.map((a) => String(a)).filter(Boolean)
      : [];

    let kind: 'canonical' | 'alias' = 'canonical';
    let score = 0;

    if (normCanonical === normalizedQuery) {
      score += 100;
    } else if (aliasList.includes(normalizedQuery)) {
      score += 90;
      kind = 'alias';
    } else if (
      normCanonical.includes(normalizedQuery) ||
      normalizedQuery.includes(normCanonical)
    ) {
      score += 70;
    } else {
      continue;
    }

    const muni = String(row.municipalityName || '').trim();
    if (cityNorm && muni && normalizeVenueNameForMemory(muni).includes(cityNorm)) {
      score += 12;
    }

    const coords = coordsFromDoc(row);
    if (coords) score += 8;

    scored.push({ row, score, kind });
  }

  if (scored.length === 0) return null;
  scored.sort((a, b) => b.score - a.score);
  const best = scored[0]!;
  const coords = coordsFromDoc(best.row);
  if (!coords) return null;

  return {
    id: String(best.row.id || ''),
    canonicalName: String(best.row.canonicalName || raw),
    address: String(best.row.address || ''),
    neighborhood: String(best.row.neighborhood || ''),
    municipalityName: String(best.row.municipalityName || input.municipalityName || ''),
    municipalityUf: String(best.row.municipalityUf || 'BA'),
    municipalityIbgeId: best.row.municipalityIbgeId as string | undefined,
    lat: coords.lat,
    lng: coords.lng,
    venueId: best.row.venueId ? String(best.row.venueId) : undefined,
    matchKind: best.kind,
  };
}

/** Alimenta memória quando um evento publicado tem localização utilizável no mapa. */
export async function upsertValidatedVenueLocationFromPublishedEvent(
  event: Record<string, unknown>
): Promise<void> {
  if (Boolean(event.isOnline)) return;

  const venueName = String(event.venueName || '').trim();
  if (venueName.length < 2 || /^local a confirmar$/i.test(venueName)) return;

  const coords = event.coordinates as { lat?: number; lng?: number } | undefined;
  const lat = Number(coords?.lat);
  const lng = Number(coords?.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;

  const geoPrecision = String(event.geoPrecision || '').trim();
  if (geoPrecision === 'city_center' || geoPrecision === 'pending') return;

  const address = String(event.address || '').trim();
  if (address.length < 4 && !event.venueId) return;

  const normalizedName = normalizeVenueNameForMemory(venueName);
  const municipalityName = String(event.municipalityName || '').trim();
  const municipalityUf = String(event.municipalityUf || 'BA')
    .trim()
    .toUpperCase()
    .slice(0, 2);
  const neighborhood = String(event.neighborhood || '').trim();
  const venueId = String(event.venueId || '').trim() || undefined;
  const eventId = String(event.id || '').trim();
  const nowIso = new Date().toISOString();

  const existing = (await ValidatedVenueLocationModel.findOne({
    normalizedName,
    ...(municipalityName
      ? { municipalityName: { $regex: new RegExp(escapeRegex(municipalityName), 'i') } }
      : {}),
  }).lean()) as Record<string, unknown> | null;

  if (existing) {
    const aliases = Array.isArray(existing.aliases)
      ? (existing.aliases as string[]).map((a) => String(a))
      : [];
    await ValidatedVenueLocationModel.findOneAndUpdate(
      { id: String(existing.id) },
      {
        $set: {
          canonicalName: venueName,
          address: address || String(existing.address || ''),
          neighborhood: neighborhood || String(existing.neighborhood || ''),
          municipalityName: municipalityName || String(existing.municipalityName || ''),
          municipalityUf: municipalityUf || String(existing.municipalityUf || 'BA'),
          ...(event.municipalityIbgeId
            ? { municipalityIbgeId: String(event.municipalityIbgeId) }
            : {}),
          coordinates: { lat, lng },
          ...(venueId ? { venueId } : {}),
          lastSourceEventId: eventId || existing.lastSourceEventId,
          validatedAt: nowIso,
          usageCount: Number(existing.usageCount ?? 0) + 1,
          aliases: pushAlias(aliases, venueName),
          updatedAt: nowIso,
        },
      }
    );
    return;
  }

  const id = `vvl-${uuidv4()}`;
  await ValidatedVenueLocationModel.findOneAndUpdate(
    { id },
    {
      $set: {
        id,
        canonicalName: venueName,
        normalizedName,
        aliases: pushAlias([], venueName),
        address,
        neighborhood,
        municipalityName,
        municipalityUf,
        ...(event.municipalityIbgeId
          ? { municipalityIbgeId: String(event.municipalityIbgeId) }
          : {}),
        coordinates: { lat, lng },
        ...(venueId ? { venueId } : {}),
        lastSourceEventId: eventId,
        validatedAt: nowIso,
        usageCount: 1,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    },
    { upsert: true }
  );
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}