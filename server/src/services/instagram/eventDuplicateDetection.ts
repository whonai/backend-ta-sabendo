import EventModel from '../../models/event';
import { instagramExternalIdFromMediaId } from '../events/instagramEventsCollectionDoc';
import { bahiaYmdHmToStartDate } from '../../utils/eventsIngestSchedule';
import { isValidYmd, normalizeHm } from '../../utils/eventSchedule';

function normalizeTitle(title: string): string {
  return title
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export type DuplicateCheckResult = {
  isLikelyDuplicate: boolean;
  existingEventId?: string;
};

const ACTIVE_STATUSES = ['pending', 'published', 'unconfirmed', 'confirmed', 'high_confidence', 'active'];

/** Antes de download/OCR — mapeia shortcode → id de evento ativo no Mongo. */
export async function findExistingInstagramEventIdsByMediaIds(
  mediaIds: string[]
): Promise<Map<string, string>> {
  const externalIds = [
    ...new Set(
      mediaIds
        .map((id) => instagramExternalIdFromMediaId(id))
        .filter((id) => id.length > 0)
    ),
  ];
  if (externalIds.length === 0) {
    return new Map();
  }

  const rows = await EventModel.find({
    source: 'instagram',
    externalId: { $in: externalIds },
    status: { $in: ACTIVE_STATUSES },
  })
    .select('id externalId')
    .lean();

  const byExternalId = new Map<string, string>();
  for (const row of rows) {
    const doc = row as { id?: string; externalId?: string };
    const ext = String(doc.externalId ?? '').trim();
    const eventId = String(doc.id ?? '').trim();
    if (ext && eventId) {
      byExternalId.set(ext, eventId);
    }
  }

  const byMediaId = new Map<string, string>();
  for (const mediaId of mediaIds) {
    const ext = instagramExternalIdFromMediaId(mediaId);
    const eventId = byExternalId.get(ext);
    if (eventId) {
      byMediaId.set(mediaId, eventId);
    }
  }
  return byMediaId;
}

export function existingInstagramEventIdForMediaId(
  mediaId: string,
  lookup: Map<string, string>
): string | undefined {
  return lookup.get(mediaId);
}

export async function findLikelyDuplicateEvent(params: {
  venueId?: string;
  title: string | null;
  date: string | null;
  startTime: string | null;
  venueName?: string | null;
  neighborhood?: string | null;
  externalId?: string;
}): Promise<DuplicateCheckResult> {
  const { title, date, startTime, venueName, neighborhood, externalId } = params;
  if (externalId) {
    const existing = await EventModel.findOne({
      source: 'instagram',
      externalId,
      status: { $in: ACTIVE_STATUSES },
    }).lean();
    if (existing) {
      return { isLikelyDuplicate: true, existingEventId: String((existing as { id: string }).id) };
    }
  }

  if (!date) {
    return { isLikelyDuplicate: false };
  }

  const normTitle = title ? normalizeTitle(title) : '';
  const normTime = startTime ? normalizeHm(startTime) : '';
  const normVenueName = venueName ? normalizeTitle(venueName) : '';
  const normHood = neighborhood ? normalizeTitle(neighborhood) : '';

  if (!normTitle && !normTime) {
    return { isLikelyDuplicate: false };
  }

  let startWindow: { $gte: Date; $lt: Date } | undefined;
  if (isValidYmd(date) && normTime) {
    const start = bahiaYmdHmToStartDate(date, normTime);
    startWindow = {
      $gte: new Date(start.getTime() - 30 * 60 * 1000),
      $lt: new Date(start.getTime() + 30 * 60 * 1000),
    };
  }

  const query: Record<string, unknown> = {
    source: 'instagram',
    status: { $in: ACTIVE_STATUSES },
    $or: [{ date }, ...(startWindow ? [{ startDate: startWindow }] : [])],
  };

  const candidates = await EventModel.find(query).lean();

  for (const row of candidates) {
    const doc = row as Record<string, unknown>;
    if (normHood) {
      const otherHood = normalizeTitle(String(doc.neighborhood || ''));
      if (otherHood && otherHood !== normHood) continue;
    }
    if (normVenueName) {
      const otherVenue = normalizeTitle(String(doc.venueName || ''));
      if (otherVenue && otherVenue !== normVenueName && !otherVenue.includes(normVenueName)) {
        continue;
      }
    }
    if (normTitle) {
      const otherTitle = normalizeTitle(String(doc.title || ''));
      if (!otherTitle) continue;
      if (otherTitle === normTitle || otherTitle.includes(normTitle) || normTitle.includes(otherTitle)) {
        return { isLikelyDuplicate: true, existingEventId: String(doc.id) };
      }
      continue;
    }
    if (normTime) {
      return { isLikelyDuplicate: true, existingEventId: String(doc.id) };
    }
  }

  return { isLikelyDuplicate: false };
}