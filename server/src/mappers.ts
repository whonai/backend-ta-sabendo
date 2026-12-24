import {
  AdminPendingEvent,
  AdminPendingEventListItem,
  AppEvent,
  EventCategory,
  EventOrigin,
  EventStatus,
  ReputationLevel,
  StreetSegment,
  UrbanIssueType,
  UrbanReport,
  Venue,
} from './types';
import {
  ensureEventScheduleFields,
  formatYmdInBahia,
  isValidYmd,
  parseIsoToBahiaSchedule,
} from './utils/eventSchedule';
import {
  sanitizeEventAddress,
  sanitizeEventDescription,
  sanitizeEventNeighborhood,
  sanitizeEventTitle,
  sanitizeEventVenueName,
} from './utils/sanitizePublicEventText';
import { normalizeAppEventCategory } from './utils/eventAppCategory';
import { normalizeEventPriceLabel } from './services/events/eventPriceLabel';
import { normalizeEventArtistsFromDocument } from './utils/normalizeEventArtists';
import { flyerFieldProvenanceForAdmin } from './services/eventExtractor/flyerFieldProvenance';
import {
  readCitySlugFromDocument,
  sanitizeEventCoordinatesForApi,
} from './services/geo/ingestGeoValidation';
import { readSportMatchContextFromEventDoc } from './services/motor-football/sportMatchContext';

function coerceEventDateYmd(raw: unknown, fallback: string): string {
  if (isValidYmd(raw)) return raw;
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    return formatYmdInBahia(raw);
  }
  if (typeof raw === 'string' && raw.trim()) {
    if (isValidYmd(raw.trim())) return raw.trim();
    const parsed = new Date(raw);
    if (!Number.isNaN(parsed.getTime())) return formatYmdInBahia(parsed);
  }
  return fallback;
}

const EVENT_CATEGORIES = new Set<string>([
  'shows',
  'bailes',
  'cultura_rua',
  'barzinho',
  'cultura',
  'esporte',
  'infantil',
  'espiritualidade',
  'palestras',
  'gastronomia',
  'espontaneo',
  // Legado (docs pré-migração)
  'teatro_arte',
  'ar_livre',
]);

const EVENT_STATUSES = new Set<string>([
  'unconfirmed', 'confirmed', 'high_confidence', 'disputed', 'closed',
  'pending', 'published', 'rejected',
]);

const LEGACY_EVENT_STATUS: Record<string, EventStatus> = {
  active: 'confirmed',
  ending_soon: 'confirmed',
  ended: 'closed',
  pending_location: 'unconfirmed',
};

const LEGACY_ORIGIN: Record<string, EventOrigin> = {
  scraped: 'platform',
};

const URBAN_TYPES = new Set<string>([
  'pothole', 'lighting', 'flooding', 'trash', 'traffic_light', 'sidewalk',
  'traffic', 'traffic_enforcement', 'construction', 'other',
]);

const LEGACY_URBAN_TYPE: Record<string, UrbanIssueType> = {
  flood: 'flooding',
  traffic_jam: 'traffic',
  accident: 'traffic',
  police_blitz: 'traffic_enforcement',
  blitz: 'traffic_enforcement',
  hazard: 'other',
  tree_down: 'other',
};

const DEFAULT_CREATOR = {
  id: 'usr_community',
  name: 'Comunidade Tá Rolando',
  reputationLevel: 'Colaborador' as ReputationLevel,
  trustworthinessScore: 85,
};

export function isLegacyEventDoc(raw: Record<string, unknown>): boolean {
  if (raw.startsAt || raw.endsAt) return true;
  const cat = raw.category as string;
  if (cat && !EVENT_CATEGORIES.has(cat)) return true;
  const st = raw.status as string;
  if (st && !EVENT_STATUSES.has(st)) return true;
  return false;
}

function scheduleFromRawDocument(raw: Record<string, unknown>): {
  fromStart: ReturnType<typeof parseIsoToBahiaSchedule>;
  fromEndTime?: string;
} {
  const startDateRaw = raw.startDate ?? raw.start_date;
  if (startDateRaw instanceof Date && !Number.isNaN(startDateRaw.getTime())) {
    const fromStart = parseIsoToBahiaSchedule(startDateRaw.toISOString());
    return { fromStart };
  }
  if (typeof startDateRaw === 'string' && startDateRaw.trim()) {
    const fromStart = parseIsoToBahiaSchedule(startDateRaw);
    return { fromStart };
  }
  const startsAt = raw.startsAt as string | undefined;
  const endsAt = raw.endsAt as string | undefined;
  const fromStart = parseIsoToBahiaSchedule(startsAt);
  const fromEndTime = endsAt ? parseIsoToBahiaSchedule(endsAt).startTime : undefined;
  return { fromStart, fromEndTime };
}

/** Geo a partir do documento Mongo (legado `coordinates` ou GeoJSON `location`). */
export function coordsFromRawDocument(
  raw: Record<string, unknown>
): { lat: number; lng: number } | undefined {
  const point = raw.coordinates as { lat?: unknown; lng?: unknown } | undefined;
  if (point && typeof point === 'object') {
    const lat = Number(point.lat);
    const lng = Number(point.lng);
    if (Number.isFinite(lat) && Number.isFinite(lng)) {
      return { lat, lng };
    }
  }

  const location = raw.location as { coordinates?: unknown } | undefined;
  const geo = location?.coordinates;
  if (Array.isArray(geo) && geo.length >= 2) {
    const lng = Number(geo[0]);
    const lat = Number(geo[1]);
    if (Number.isFinite(lat) && Number.isFinite(lng)) {
      return { lat, lng };
    }
  }

  return undefined;
}

export function toAppEvent(raw: Record<string, unknown>): AppEvent {
  const id = String(raw.id || '');
  const { fromStart, fromEndTime } = scheduleFromRawDocument(raw);
  const fromEnd = fromEndTime;

  let category = normalizeAppEventCategory(String(raw.category || 'shows')) as EventCategory;
  if (!EVENT_CATEGORIES.has(category)) {
    category = 'shows';
  }

  let status = (raw.status as EventStatus) || 'unconfirmed';
  if (!EVENT_STATUSES.has(status)) {
    status = LEGACY_EVENT_STATUS[status] || 'unconfirmed';
  }

  let origin = (raw.origin as EventOrigin) || 'user';
  if ((raw.origin as string) === 'scraped') origin = LEGACY_ORIGIN.scraped;

  const createdByRaw = raw.createdBy as AppEvent['createdBy'] | undefined;
  const createdBy = createdByRaw?.id
    ? createdByRaw
    : DEFAULT_CREATOR;

  const coords = coordsFromRawDocument(raw);
  const citySlug = readCitySlugFromDocument(raw);

  const dateFallback = fromStart.date;
  const schedule = ensureEventScheduleFields({
    date: coerceEventDateYmd(raw.date, dateFallback),
    dayLabel: raw.dayLabel as string | undefined,
    startTime: (raw.startTime as string | undefined) || fromStart.startTime,
    endTime: (raw.endTime as string | undefined) || fromEnd,
  });

  const rawGeoStatus = String(raw.geoStatus ?? '').trim() as
    | 'verified'
    | 'fallback_center'
    | 'needs_review'
    | '';

  let hasGeo =
    rawGeoStatus !== 'needs_review' &&
    coords?.lat != null &&
    coords?.lng != null &&
    Number.isFinite(coords.lat) &&
    Number.isFinite(coords.lng);

  let safeCoords =
    hasGeo && coords
      ? sanitizeEventCoordinatesForApi(coords.lat, coords.lng, citySlug)
      : null;
  if (hasGeo && !safeCoords) {
    hasGeo = false;
  }

  const rawGeoPrecision = raw.geoPrecision ?? raw.geo_precision;
  let geoPrecision: AppEvent['geoPrecision'] =
    rawGeoPrecision === 'exact' ||
    rawGeoPrecision === 'approximate' ||
    rawGeoPrecision === 'neighborhood' ||
    rawGeoPrecision === 'city_center' ||
    rawGeoPrecision === 'pending'
      ? rawGeoPrecision
      : undefined;
  if (hasGeo === false && coords) {
    geoPrecision = 'pending';
  }

  const title = sanitizeEventTitle(String(raw.title || 'Sem título'));
  const description = sanitizeEventDescription(
    String(raw.description || ''),
    title,
  );
  const artists = normalizeEventArtistsFromDocument(raw);
  const sportMatch = readSportMatchContextFromEventDoc(raw);

  return {
    id,
    title,
    description,
    category,
    venueName: sanitizeEventVenueName(String(raw.venueName || '')),
    address: sanitizeEventAddress(String(raw.address || '')),
    neighborhood: sanitizeEventNeighborhood(String(raw.neighborhood ?? '').trim()),
    coordinates: hasGeo && safeCoords
      ? { lat: safeCoords.lat, lng: safeCoords.lng }
      : { lat: Number.NaN, lng: Number.NaN },
    date: schedule.date,
    dayLabel: schedule.dayLabel,
    startTime: schedule.startTime,
    timeTbd: raw.timeTbd === true ? true : undefined,
    endTime: schedule.endTime,
    price: normalizeEventPriceLabel(raw.price as string | undefined),
    imageUrl: String(
      raw.imageUrl ||
        'https://images.unsplash.com/photo-1514525253161-7a46d19cd819?auto=format&fit=crop&w=800&q=80'
    ),
    externalLink: raw.externalLink as string | undefined,
    interestedCount: Number(raw.interestedCount ?? 0),
    goingCount: Number(raw.goingCount ?? 0),
    currentAttendees: Number(raw.currentAttendees ?? 0),
    status,
    origin,
    venueId: raw.venueId as string | undefined,
    confirmationsCount: Number(raw.confirmationsCount ?? 0),
    disputesCount: Number(raw.disputesCount ?? 0),
    evidenceCount: Number(raw.evidenceCount ?? 0),
    reliabilityScore: Number(raw.reliabilityScore ?? 70),
    hasUserRsvpGoing: raw.hasUserRsvpGoing as boolean | undefined,
    hasUserRsvpInterested: raw.hasUserRsvpInterested as boolean | undefined,
    hasUserCheckedIn: raw.hasUserCheckedIn as boolean | undefined,
    hasUserConfirmed: raw.hasUserConfirmed as boolean | undefined,
    createdBy,
    createdAt: String(raw.createdAt || new Date().toISOString()),
    updatedAt: String(raw.updatedAt || new Date().toISOString()),
    municipalityIbgeId: raw.municipalityIbgeId ? String(raw.municipalityIbgeId) : undefined,
    municipalityName: raw.municipalityName ? String(raw.municipalityName) : undefined,
    municipalityUf: raw.municipalityUf ? String(raw.municipalityUf) : undefined,
    eventPushNotifiedAt: raw.eventPushNotifiedAt ? String(raw.eventPushNotifiedAt) : undefined,
    eventPushLastSent:
      raw.eventPushLastSent != null && raw.eventPushLastSent !== ''
        ? Number(raw.eventPushLastSent)
        : undefined,
    eventPushLastSubscriptionCount:
      raw.eventPushLastSubscriptionCount != null && raw.eventPushLastSubscriptionCount !== ''
        ? Number(raw.eventPushLastSubscriptionCount)
        : undefined,
    ...(geoPrecision ? { geoPrecision } : {}),
    ...(rawGeoStatus === 'verified' ||
    rawGeoStatus === 'fallback_center' ||
    rawGeoStatus === 'needs_review'
      ? { geoStatus: rawGeoStatus }
      : {}),
    ...(raw.addressRaw ? { addressRaw: String(raw.addressRaw) } : {}),
    ...(artists ? { artists } : {}),
    ...(sportMatch.sportCompetition ? { sportCompetition: sportMatch.sportCompetition } : {}),
    ...(sportMatch.sportMatchNote ? { sportMatchNote: sportMatch.sportMatchNote } : {}),
    ...(raw.source ? { source: String(raw.source) } : {}),
    ...(Array.isArray(raw.sources) && raw.sources.length > 0
      ? {
          sources: raw.sources
            .map((item) => String(item).trim())
            .filter(Boolean),
        }
      : {}),
  };
}

export function toAdminPendingEventListItem(
  raw: Record<string, unknown>
): AdminPendingEventListItem {
  const { fromStart } = scheduleFromRawDocument(raw);
  const coords = coordsFromRawDocument(raw);
  const schedule = ensureEventScheduleFields({
    date: coerceEventDateYmd(raw.date, fromStart.date || formatYmdInBahia()),
    dayLabel: raw.dayLabel as string | undefined,
    startTime: (raw.startTime as string | undefined) || fromStart.startTime || '',
    endTime: raw.endTime as string | undefined,
  });

  let category = normalizeAppEventCategory(String(raw.category || 'shows')) as AdminPendingEventListItem['category'];
  if (!EVENT_CATEGORIES.has(category)) {
    category = 'shows';
  }

  const imageUrl = String(raw.imageUrl || '').trim();

  const pendingTitle = sanitizeEventTitle(String(raw.title || 'Sem título'));
  const pendingDescription = sanitizeEventDescription(
    String(raw.description || ''),
    pendingTitle,
  ).slice(0, 280);

  const rawStatus = String(raw.status || 'pending');
  const listStatus: AdminPendingEventListItem['status'] =
    rawStatus === 'pending_location' ? 'pending_location' : 'pending';

  return {
    id: String(raw.id || ''),
    status: listStatus,
    title: pendingTitle,
    description: pendingDescription,
    category,
    venueId: raw.venueId as string | undefined,
    venueName: sanitizeEventVenueName(String(raw.venueName || '')),
    address: sanitizeEventAddress(String(raw.address || '')),
    neighborhood: sanitizeEventNeighborhood(String(raw.neighborhood || 'Centro')),
    ...(coords?.lat != null && Number.isFinite(coords.lat) && coords.lng != null
      ? { coordinates: { lat: coords.lat, lng: coords.lng ?? 0 } }
      : {}),
    date: schedule.date,
    dayLabel: schedule.dayLabel,
    startTime: schedule.startTime,
    endTime: schedule.endTime,
    price: String(raw.price ?? ''),
    imageUrl,
    externalLink: raw.externalLink as string | undefined,
    artist: (raw.artist as string | undefined) || undefined,
    artists: normalizeEventArtistsFromDocument(raw),
    source: raw.source as string | undefined,
    origin: raw.origin as string | undefined,
    sourceInstagramUsername: raw.sourceInstagramUsername as string | undefined,
    municipalityIbgeId: raw.municipalityIbgeId as string | undefined,
    municipalityName: raw.municipalityName as string | undefined,
    municipalityUf: raw.municipalityUf as string | undefined,
    extractionConfidence: raw.extractionConfidence as number | undefined,
    incompleteFields: raw.incompleteFields as string[] | undefined,
    possibleDuplicateOf: raw.possibleDuplicateOf as string | undefined,
    detectedAt: raw.detectedAt as string | undefined,
    flyerExtractConfidence: raw.flyerExtractConfidence as
      | AdminPendingEventListItem['flyerExtractConfidence']
      | undefined,
    reviewReason: raw.reviewReason as string | undefined,
    pendingReason: raw.pendingReason as string | undefined,
    fieldProvenance: flyerFieldProvenanceForAdmin(raw.fieldProvenance),
    geoStatus: raw.geoStatus as AdminPendingEventListItem['geoStatus'],
    addressRaw: raw.addressRaw ? String(raw.addressRaw) : undefined,
    geoPrecision: raw.geoPrecision as AdminPendingEventListItem['geoPrecision'],
  };
}

export function toAdminPendingEvent(raw: Record<string, unknown>): AdminPendingEvent {
  const base = toAppEvent(raw);
  return {
    ...base,
    source: raw.source as AdminPendingEvent['source'],
    extractionConfidence: raw.extractionConfidence as number | undefined,
    extractedText: raw.extractedText as string | undefined,
    sourceInstagramUsername: raw.sourceInstagramUsername as string | undefined,
    sourceMediaId: raw.sourceMediaId as string | undefined,
    detectedAt: raw.detectedAt as string | undefined,
    artist: (raw.artist as string | null | undefined) ?? undefined,
    artists: normalizeEventArtistsFromDocument(raw),
    incompleteFields: raw.incompleteFields as string[] | undefined,
    possibleDuplicateOf: raw.possibleDuplicateOf as string | undefined,
  };
}

export function isLegacyUrbanDoc(raw: Record<string, unknown>): boolean {
  if (raw.type && URBAN_TYPES.has(String(raw.type))) return false;
  return Boolean(raw.category);
}

export function toUrbanReport(raw: Record<string, unknown>): UrbanReport {
  let type = raw.type as UrbanIssueType | undefined;
  if (!type || !URBAN_TYPES.has(type)) {
    const legacy = raw.category as string;
    type = LEGACY_URBAN_TYPE[legacy] || 'other';
  }

  const createdByRaw = raw.createdBy as UrbanReport['createdBy'] | undefined;
  const createdBy = createdByRaw?.id
    ? createdByRaw
    : {
        id: 'usr_community',
        name: 'Comunidade',
        reputationLevel: 'Colaborador' as ReputationLevel,
      };

  let status = (raw.status as EventStatus) || 'confirmed';
  if (!EVENT_STATUSES.has(status)) status = 'confirmed';

  const coords = raw.coordinates as { lat: number; lng: number } | undefined;
  const createdAt = String(raw.createdAt || new Date().toISOString());

  return {
    id: String(raw.id || ''),
    type,
    title: String(raw.title || raw.description || 'Relato urbano'),
    description: raw.description as string | undefined,
    streetName: String(raw.streetName || ''),
    neighborhood: String(raw.neighborhood || 'Centro'),
    coordinates: coords?.lat != null ? { lat: coords.lat, lng: coords.lng ?? 0 } : { lat: -12.2575, lng: -38.9668 },
    status,
    confirmationsCount: Number(raw.confirmationsCount ?? 0),
    disputesCount: Number(raw.disputesCount ?? raw.denialsCount ?? 0),
    imageUrl: raw.imageUrl as string | undefined,
    reliabilityScore: Number(raw.reliabilityScore ?? 60),
    hasUserConfirmed: raw.hasUserConfirmed as boolean | undefined,
    createdBy,
    createdAt,
    lastConfirmedAt: String(raw.lastConfirmedAt || createdAt),
  };
}

export function toStreetSegment(raw: Record<string, unknown>): StreetSegment {
  const pathFromLegacy = Array.isArray(raw.coordinates)
    ? (raw.coordinates as { lat: number; lng: number }[]).map(
        (c): [number, number] => [c.lat, c.lng]
      )
    : undefined;

  return {
    id: String(raw.id || ''),
    streetName: String(raw.streetName || raw.name || ''),
    neighborhood: String(raw.neighborhood || ''),
    condition: (raw.condition as StreetSegment['condition']) || 'insufficient_data',
    path: (raw.path as [number, number][] | undefined) || pathFromLegacy || [],
    evaluationsCount: Number(raw.evaluationsCount ?? 0),
    confidenceScore: Number(raw.confidenceScore ?? 50),
    lastUpdated: String(raw.lastUpdated || 'Há pouco'),
    history: (raw.history as StreetSegment['history']) || [],
    recentComments: raw.recentComments as string[] | undefined,
  };
}

export function toVenue(raw: Record<string, unknown>, activeEventsCount = 0): Venue & { source?: string } {
  const coords = raw.coordinates as { lat: number; lng: number };
  return {
    id: String(raw.id || ''),
    name: String(raw.name || ''),
    category: String(raw.category || ''),
    isVerified: Boolean(raw.isVerified),
    address: String(raw.address || ''),
    neighborhood: String(raw.neighborhood || ''),
    coordinates: { lat: coords.lat, lng: coords.lng },
    photoUrl: String(raw.photoUrl || ''),
    description: String(raw.description || ''),
    openingHours: String(raw.openingHours || ''),
    activeEventsCount,
    claimedByOwner: raw.claimedByOwner as boolean | undefined,
    source: raw.source as 'osm' | 'curated' | undefined,
    municipalityIbgeId: raw.municipalityIbgeId ? String(raw.municipalityIbgeId) : undefined,
    municipalityName: raw.municipalityName ? String(raw.municipalityName) : undefined,
    municipalityUf: raw.municipalityUf ? String(raw.municipalityUf) : undefined,
  };
}
