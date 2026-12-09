import EventModel from '../../models/event';
import InstagramRadarProfileModel from '../../models/instagramRadarProfile';
import InstagramStoryModel from '../../models/instagramStory';
import { toAppEvent } from '../../mappers';
import type { AppEvent } from '../../types';

async function radarMonitorHandles(): Promise<string[]> {
  const rows = await InstagramRadarProfileModel.find().select('handle').lean();
  return rows
    .map((raw) =>
      String((raw as Record<string, unknown>).handle || '')
        .replace(/^@+/, '')
        .toLowerCase()
        .trim()
    )
    .filter(Boolean);
}

export async function listRadarInstagramPendingEvents(): Promise<AppEvent[]> {
  const handles = await radarMonitorHandles();
  if (handles.length === 0) {
    return [];
  }

  const storyRows = await InstagramStoryModel.find({ username: { $in: handles } })
    .select('linkedEventId')
    .lean();

  const linkedEventIds = [
    ...new Set(
      storyRows
        .map((r) => String((r as Record<string, unknown>).linkedEventId || '').trim())
        .filter(Boolean)
    ),
  ];

  const orClauses: Record<string, unknown>[] = [
    { sourceInstagramUsername: { $in: handles } },
  ];
  if (linkedEventIds.length > 0) {
    orClauses.push({ id: { $in: linkedEventIds } });
  }

  const rows = await EventModel.find({
    status: 'pending',
    source: 'instagram',
    $or: orClauses,
  })
    .sort({ createdAt: -1, startDate: -1 })
    .lean();

  return rows.map((r) => toAppEvent(r as Record<string, unknown>));
}