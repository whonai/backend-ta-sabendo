import { v4 as uuidv4 } from 'uuid';
import {
  bahiaYmdHmToStartDate,
  computeExpiresAtFromStart,
  municipalityToCitySlug,
} from '../../utils/eventsIngestSchedule';
import { isValidYmd, normalizeHm } from '../../utils/eventSchedule';
import { instagramIngestMongoUpdate } from './instagramEventsCollectionDoc';
import type { GeoPrecision } from '../geo/ingestGeoValidation';
import type { EventGeoStatus, FlyerLocationCandidate } from '../geo/eventGeoTypes';
import { normalizeEventArtistsFromValues } from '../../utils/normalizeEventArtists';
import {
  sanitizeFlyerFieldProvenance,
  type FlyerExtractFieldProvenance,
} from '../eventExtractor/flyerFieldProvenance';

export type FlyerIaPublishInput = {
  title: string;
  description?: string;
  artists?: string[];
  category: string;
  date: string;
  startTime: string;
  venueName: string;
  venueId?: string;
  neighborhood?: string;
  city: string;
  state: string;
  suggestedAddress?: string;
  address?: string;
  price?: string;
  isFree?: boolean;
  isOnline?: boolean;
  lat?: number | null;
  lng?: number | null;
  geoPrecision?: GeoPrecision;
  geoStatus?: EventGeoStatus;
  addressRaw?: string;
  locationCandidates?: FlyerLocationCandidate[];
  imageUrl?: string;
  externalLink?: string;
  status?: 'pending' | 'published';
  incompleteFields?: string[];
  pendingReason?: string;
  pendingReasons?: string[];
  reviewReason?: string;
  flyerExtractConfidence?: 'high' | 'medium' | 'low';
  autoPublished?: boolean;
  publishSource?: string;
  source?: string;
  organizerContact?: string;
  municipalityIbgeId?: string;
  municipalityName?: string;
  municipalityUf?: string;
  fieldProvenance?: FlyerExtractFieldProvenance;
};

export function buildFlyerIaEventsCollectionDoc(
  input: FlyerIaPublishInput,
  externalId?: string
): Record<string, unknown> {
  const ext = (externalId || uuidv4()).trim();
  const sourceKey = (input.source || 'flyer_ia').trim() || 'flyer_ia';
  const idPrefix =
    sourceKey === 'organizer'
      ? 'organizer'
      : sourceKey === 'instagram'
        ? 'instagram'
        : 'flyer_ia';
  const id = `${idPrefix}-${ext}`;
  const nowIso = new Date().toISOString();

  const dateYmd = isValidYmd(input.date) ? input.date : formatFallbackDate();
  const startTime = normalizeHm(input.startTime || '20:00');
  const startDate = bahiaYmdHmToStartDate(dateYmd, startTime);
  const expiresAt = computeExpiresAtFromStart(startDate);

  const municipalityName = (input.municipalityName || input.city).trim() || 'Feira de Santana';
  const municipalityUf = (input.municipalityUf || input.state).trim().toUpperCase().slice(0, 2) || 'BA';
  const municipalityIbgeId = (input.municipalityIbgeId || '').trim();
  const citySlug = municipalityToCitySlug(municipalityName, municipalityUf);

  const lat = input.lat;
  const lng = input.lng;
  const mapPinVisible = input.geoStatus !== 'needs_review';
  const hasGeo =
    mapPinVisible &&
    lat != null &&
    lng != null &&
    Number.isFinite(lat) &&
    Number.isFinite(lng);

  const priceRaw = (input.price || '').trim();
  const isFree = input.isFree ?? /^gr[aá]tis$/i.test(priceRaw);
  const artists = normalizeEventArtistsFromValues(input.artists);

  return {
    id,
    externalId: ext,
    source: sourceKey,
    title: input.title.trim(),
    ...(input.description?.trim() ? { description: input.description.trim() } : {}),
    ...(artists ? { artists } : {}),
    category: input.category.trim() || 'shows',
    date: dateYmd,
    startTime,
    startDate,
    expiresAt,
    venueName: input.venueName.trim() || 'Local a confirmar',
    ...(input.venueId?.trim() ? { venueId: input.venueId.trim() } : {}),
    ...(input.address?.trim()
      ? { address: input.address.trim() }
      : input.suggestedAddress?.trim()
        ? { address: input.suggestedAddress.trim() }
        : {}),
    ...(input.neighborhood?.trim() ? { neighborhood: input.neighborhood.trim() } : {}),
    ...(input.isOnline ? { isOnline: true } : {}),
    citySlug,
    ...(municipalityIbgeId
      ? {
          municipalityIbgeId,
          municipalityName,
          municipalityUf,
        }
      : {}),
    ...(hasGeo
      ? {
          location: { type: 'Point', coordinates: [lng!, lat!] },
          coordinates: { lat, lng },
        }
      : {}),
    ...(hasGeo && input.geoPrecision ? { geoPrecision: input.geoPrecision } : {}),
    ...(input.geoStatus ? { geoStatus: input.geoStatus } : {}),
    ...(input.addressRaw?.trim() ? { addressRaw: input.addressRaw.trim() } : {}),
    ...(input.locationCandidates?.length
      ? { locationCandidates: input.locationCandidates }
      : {}),
    price: isFree ? 'Gratuito' : priceRaw || undefined,
    isFree,
    ...(input.imageUrl?.trim() ? { imageUrl: input.imageUrl.trim() } : {}),
    externalLink: (input.externalLink || '').trim() || 'https://tarolando.app',
    status: input.status === 'published' ? 'published' : 'pending',
    ...(input.incompleteFields?.length ? { incompleteFields: input.incompleteFields } : {}),
    ...(input.pendingReason?.trim() ? { pendingReason: input.pendingReason.trim() } : {}),
    ...(input.pendingReasons?.length ? { pendingReasons: input.pendingReasons } : {}),
    ...(input.reviewReason?.trim() ? { reviewReason: input.reviewReason.trim() } : {}),
    ...(input.flyerExtractConfidence
      ? { flyerExtractConfidence: input.flyerExtractConfidence }
      : {}),
    ...(input.autoPublished === true ? { autoPublished: true } : {}),
    ...(input.publishSource?.trim() ? { publishSource: input.publishSource.trim() } : {}),
    ...(input.organizerContact?.trim()
      ? { organizerContact: input.organizerContact.trim() }
      : {}),
    ...(sanitizeFlyerFieldProvenance(input.fieldProvenance)
      ? { fieldProvenance: sanitizeFlyerFieldProvenance(input.fieldProvenance) }
      : {}),
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

function formatFallbackDate(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function flyerIaMongoUpsert(doc: Record<string, unknown>): {
  $set: Record<string, unknown>;
  $unset: Record<string, ''>;
} {
  return instagramIngestMongoUpdate(doc);
}