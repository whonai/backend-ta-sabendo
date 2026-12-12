import EventModel from '../../models/event';
import { findExactContentDuplicate } from '../../utils/eventContentDuplicate';
import { sanitizeFlyerFieldProvenance } from '../eventExtractor/flyerFieldProvenance';

const ACTIVE_STATUSES = ['pending', 'published', 'unconfirmed', 'confirmed', 'high_confidence', 'active'];

const EVENT_DEDUP_QUERY_PROJECTION = { imageUrl: 0 } as const;

export function normalizeFlyerTitleForMatch(title: string): string {
  return title
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeFlyerVenueForMatch(value: string): string {
  return normalizeFlyerTitleForMatch(value);
}

export function titlesLikelySame(a: string, b: string): boolean {
  const na = normalizeFlyerTitleForMatch(a);
  const nb = normalizeFlyerTitleForMatch(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  if (na.length >= 6 && nb.length >= 6 && (na.includes(nb) || nb.includes(na))) return true;
  const aTokens = new Set(na.split(' ').filter((t) => t.length >= 3));
  const bTokens = new Set(nb.split(' ').filter((t) => t.length >= 3));
  if (aTokens.size === 0 || bTokens.size === 0) return false;
  let overlap = 0;
  for (const t of aTokens) {
    if (bTokens.has(t)) overlap += 1;
  }
  const minSize = Math.min(aTokens.size, bTokens.size);
  return overlap >= 2 && overlap / minSize >= 0.5;
}

function venuesCompatible(
  candidate: Record<string, unknown>,
  existing: Record<string, unknown>
): boolean {
  const cVenueId = String(candidate.venueId || '').trim();
  const eVenueId = String(existing.venueId || '').trim();
  if (cVenueId && eVenueId && cVenueId === eVenueId) return true;

  const cVenue = normalizeFlyerVenueForMatch(String(candidate.venueName || ''));
  const eVenue = normalizeFlyerVenueForMatch(String(existing.venueName || ''));
  if (cVenue && eVenue) {
    if (cVenue === eVenue || cVenue.includes(eVenue) || eVenue.includes(cVenue)) return true;
  }

  const cHood = normalizeFlyerVenueForMatch(String(candidate.neighborhood || ''));
  const eHood = normalizeFlyerVenueForMatch(String(existing.neighborhood || ''));
  if (cHood && eHood && cHood === eHood && (cVenue || eVenue)) return true;

  return false;
}

export type FlyerRegistrationMatch = {
  existingEventId: string;
  existingStatus: string;
  existing: Record<string, unknown>;
  matchKind: 'exact' | 'fuzzy';
};

export async function findFlyerRegistrationMatch(
  doc: Record<string, unknown>
): Promise<FlyerRegistrationMatch | null> {
  const exact = await findExactContentDuplicate({ candidate: doc });
  if (exact.isDuplicate && exact.existingEventId) {
    const existingRaw = await EventModel.findOne({ id: exact.existingEventId })
      .select(EVENT_DEDUP_QUERY_PROJECTION)
      .lean();
    const existing = (existingRaw || {}) as Record<string, unknown>;
    return {
      existingEventId: exact.existingEventId,
      existingStatus: String(existing.status || ''),
      existing,
      matchKind: 'exact',
    };
  }

  const date = String(doc.date || '').trim();
  const title = String(doc.title || '').trim();
  if (!date || !title) return null;

  const rows = await EventModel.find({
    date,
    status: { $in: ACTIVE_STATUSES },
  })
    .select(EVENT_DEDUP_QUERY_PROJECTION)
    .limit(40)
    .lean();

  for (const row of rows) {
    const existing = row as Record<string, unknown>;
    const existingId = String(existing.id || '');
    if (!existingId) continue;
    if (!venuesCompatible(doc, existing)) continue;
    const otherTitle = String(existing.title || '');
    if (!titlesLikelySame(title, otherTitle)) continue;
    return {
      existingEventId: existingId,
      existingStatus: String(existing.status || ''),
      existing,
      matchKind: 'fuzzy',
    };
  }

  return null;
}

function preferStrongerString(existing: string, incoming: string): string {
  const ta = existing.trim();
  const tb = incoming.trim();
  if (!ta) return tb;
  if (!tb) return ta;
  if (tb.length > ta.length + 2) return tb;
  return ta;
}

function preferNonGenericVenue(existing: string, incoming: string): string {
  const generic = (v: string) => /^local a confirmar$/i.test(v.trim()) || v.trim().length < 2;
  if (generic(existing) && !generic(incoming)) return incoming.trim();
  if (!generic(existing) && generic(incoming)) return existing.trim();
  return preferStrongerString(existing, incoming);
}

/** Enriquece pending/publicado com campos complementares do novo ingest (sem sobrescrever dados fortes). */
export function mergeFlyerIngestIntoExistingDoc(
  existing: Record<string, unknown>,
  incoming: Record<string, unknown>
): Record<string, unknown> {
  const merged: Record<string, unknown> = {
    ...existing,
    ...incoming,
    id: existing.id,
    externalId: existing.externalId ?? incoming.externalId,
    createdAt: existing.createdAt ?? incoming.createdAt,
    updatedAt: new Date().toISOString(),
  };

  merged.title = preferStrongerString(String(existing.title || ''), String(incoming.title || ''));
  merged.description = preferStrongerString(
    String(existing.description || ''),
    String(incoming.description || '')
  );
  merged.address = preferStrongerString(String(existing.address || ''), String(incoming.address || ''));
  merged.neighborhood = preferStrongerString(
    String(existing.neighborhood || ''),
    String(incoming.neighborhood || '')
  );
  merged.venueName = preferNonGenericVenue(
    String(existing.venueName || ''),
    String(incoming.venueName || '')
  );

  const existingDate = String(existing.date || '').trim();
  const incomingDate = String(incoming.date || '').trim();
  if (existingDate && !incomingDate) {
    merged.date = existingDate;
  } else if (!existingDate && incomingDate) {
    merged.date = incomingDate;
  } else {
    merged.date = existingDate || incomingDate;
  }

  const existingCity = String(existing.municipalityName || existing.city || '').trim();
  const incomingCity = String(incoming.municipalityName || incoming.city || '').trim();
  if (existingCity && !incomingCity) {
    merged.municipalityName = existingCity;
    merged.city = existingCity;
  }

  const existingGeo = String(existing.geoPrecision || '').trim();
  const incomingGeo = String(incoming.geoPrecision || '').trim();
  const geoRank: Record<string, number> = {
    exact: 4,
    approximate: 3,
    neighborhood: 2,
    city_center: 1,
    pending: 0,
  };
  if ((geoRank[existingGeo] ?? 0) >= (geoRank[incomingGeo] ?? 0)) {
    merged.geoPrecision = existing.geoPrecision ?? incoming.geoPrecision;
    merged.coordinates = existing.coordinates ?? incoming.coordinates;
    merged.lat = existing.lat ?? incoming.lat;
    merged.lng = existing.lng ?? incoming.lng;
  }

  const existingFp = sanitizeFlyerFieldProvenance(existing.fieldProvenance);
  const incomingFp = sanitizeFlyerFieldProvenance(incoming.fieldProvenance);
  if (incomingFp) {
    merged.fieldProvenance = existingFp ? { ...existingFp, ...incomingFp } : incomingFp;
  } else if (existingFp) {
    merged.fieldProvenance = existingFp;
  }

  const existingArtists = Array.isArray(existing.artists) ? existing.artists.map(String) : [];
  const incomingArtists = Array.isArray(incoming.artists) ? incoming.artists.map(String) : [];
  if (incomingArtists.length > 0) {
    merged.artists = [...new Set([...existingArtists, ...incomingArtists])];
  }

  const existingIncomplete = Array.isArray(existing.incompleteFields)
    ? existing.incompleteFields.map(String)
    : [];
  const incomingIncomplete = Array.isArray(incoming.incompleteFields)
    ? incoming.incompleteFields.map(String)
    : [];
  const nextIncomplete = existingIncomplete.filter((f) => incomingIncomplete.includes(f));
  if (nextIncomplete.length > 0) {
    merged.incompleteFields = [...new Set(nextIncomplete)];
  } else {
    delete merged.incompleteFields;
  }

  if (!String(existing.imageUrl || '').trim() && String(incoming.imageUrl || '').trim()) {
    merged.imageUrl = incoming.imageUrl;
  } else if (String(existing.imageUrl || '').trim()) {
    merged.imageUrl = existing.imageUrl;
  }

  return merged;
}

export function dedupeFlyerPersistBodiesInBatch<
  T extends {
    title?: string;
    date?: string;
    startTime?: string;
    venueName?: string;
    neighborhood?: string;
    venueId?: string;
  },
>(bodies: T[]): T[] {
  const kept: T[] = [];
  for (const body of bodies) {
    const duplicateInBatch = kept.some((prev) => {
      if (String(prev.date || '') !== String(body.date || '')) return false;
      if (String(prev.startTime || '') !== String(body.startTime || '')) return false;
      if (!venuesCompatible(prev as Record<string, unknown>, body as Record<string, unknown>)) {
        return false;
      }
      return titlesLikelySame(String(prev.title || ''), String(body.title || ''));
    });
    if (!duplicateInBatch) kept.push(body);
  }
  return kept;
}