import EventModel from '../../models/event';
import { normalizeHm } from '../../utils/eventSchedule';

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

export async function findLikelyDuplicateEvent(params: {
  venueId: string;
  title: string | null;
  date: string | null;
  startTime: string | null;
  venueName?: string | null;
  neighborhood?: string | null;
}): Promise<DuplicateCheckResult> {
  const { venueId, title, date, startTime, venueName, neighborhood } = params;
  if (!date || !venueId) {
    return { isLikelyDuplicate: false };
  }

  const normTitle = title ? normalizeTitle(title) : '';
  const normTime = startTime ? normalizeHm(startTime) : '';
  const normVenueName = venueName ? normalizeTitle(venueName) : '';
  const normHood = neighborhood ? normalizeTitle(neighborhood) : '';

  if (!normTitle && !normTime) {
    return { isLikelyDuplicate: false };
  }

  const query: Record<string, unknown> = {
    venueId,
    date,
    status: { $in: ['pending', 'published', 'unconfirmed', 'confirmed', 'high_confidence'] },
  };
  if (normTime) {
    query.startTime = normTime;
  }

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
