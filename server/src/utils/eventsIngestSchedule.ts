/** Helpers de agenda/TTL para documentos enxutos na coleção `events` (ingestão). */

import { normalizeHm } from './eventSchedule';

const TZ_OFFSET = '-03:00';

export const EVENTS_INGEST_LEGACY_UNSET: string[] = [
  'artist',
  'dayLabel',
  'detectedAt',
  'incompleteFields',
  'extractionConfidence',
  'eventPushNotifiedAt',
  'eventPushLastSent',
  'eventPushLastSubscriptionCount',
  'interestedCount',
  'goingCount',
  'currentAttendees',
  'confirmationsCount',
  'disputesCount',
  'evidenceCount',
  'date',
  'startTime',
  'endTime',
  'start_date',
  'end_date',
  'expires_at',
  'external_id',
  'city_slug',
  'origin',
  'sympla_category',
  'app_category',
  'ticket_url',
  'is_free',
  'scraped_at',
  'is_online',
  'sourceInstagramUsername',
  'sourceMediaId',
  'extractedText',
  'description',
  'possibleDuplicateOf',
  'reliabilityScore',
  'hasUserRsvpGoing',
  'hasUserRsvpInterested',
  'hasUserCheckedIn',
  'hasUserConfirmed',
  'createdBy',
  'venueId',
];

export function bahiaYmdHmToStartDate(ymd: string, hm: string): Date {
  const pad = (n: number) => String(n).padStart(2, '0');
  const [y, m, d] = ymd.split('-').map(Number);
  const [h, min] = hm.split(':').map(Number);
  const iso = `${y}-${pad(m)}-${pad(d)}T${pad(h)}:${pad(min)}:00${TZ_OFFSET}`;
  const dt = new Date(iso);
  return Number.isNaN(dt.getTime()) ? new Date() : dt;
}

/** `startDate` + `expiresAt` para POST comunidade / ingestão manual com date YMD. */
export function resolveEventStartAndExpiresAt(
  dateYmd: string,
  startTimeHm: string,
  endTimeHm?: string
): { startDate: Date; expiresAt: Date } {
  const startTime = normalizeHm(startTimeHm);
  const startDate = bahiaYmdHmToStartDate(dateYmd, startTime);
  if (!endTimeHm?.trim()) {
    return { startDate, expiresAt: computeExpiresAtFromStart(startDate) };
  }
  const end = bahiaYmdHmToStartDate(dateYmd, normalizeHm(endTimeHm));
  if (end.getTime() > startDate.getTime()) {
    return {
      startDate,
      expiresAt: computeExpiresAtFromStart(startDate, end.toISOString()),
    };
  }
  return { startDate, expiresAt: computeExpiresAtFromStart(startDate) };
}

export function computeExpiresAtFromStart(start: Date, endIso?: string | null): Date {
  if (endIso) {
    const end = new Date(endIso);
    if (!Number.isNaN(end.getTime()) && end.getTime() > start.getTime()) {
      return end;
    }
  }
  return new Date(start.getTime() + 12 * 60 * 60 * 1000);
}

export function municipalityToCitySlug(name: string, uf: string): string {
  const slug = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const ufSlug = uf.trim().toLowerCase();
  return slug && ufSlug ? `${slug}-${ufSlug}` : slug || ufSlug;
}

export function extractCitySlugFromAddressOrText(text: string): string | null {
  const t = text.trim();
  if (!t) return null;

  const dash = t.match(
    /([A-Za-zÀ-ú][A-Za-zÀ-ú\s]{2,40}?)\s*[-–,]\s*(BA|SP|RJ|MG|PE|CE|DF|GO|PR|RS|SC|ES|PA|AM|MT|MS|PB|RN|AL|SE|PI|MA|TO|RO|AC|AP|RR)\b/i
  );
  if (dash) {
    return municipalityToCitySlug(dash[1].trim(), dash[2].toUpperCase());
  }
  return null;
}

export function legacyUnsetPayload(): Record<string, ''> {
  const out: Record<string, ''> = {};
  for (const key of EVENTS_INGEST_LEGACY_UNSET) {
    out[key] = '';
  }
  return out;
}