import { v4 as uuidv4 } from 'uuid';
import InstagramRadarProfileModel from '../../models/instagramRadarProfile';
import { normalizeInstagramRadarHandle } from './normalizeInstagramRadarHandle';

export async function upsertInstagramRadarProfileForVenue(input: {
  handle: string;
  venueId: string;
}): Promise<void> {
  const normalized = normalizeInstagramRadarHandle(input.handle);
  if (!normalized.ok) return;

  const venueId = String(input.venueId || '').trim();
  if (!venueId) return;

  const now = new Date();
  const existing = await InstagramRadarProfileModel.findOne({ handle: normalized.handle }).lean();

  if (existing) {
    const row = existing as Record<string, unknown>;
    await InstagramRadarProfileModel.updateOne(
      { handle: normalized.handle },
      {
        venueId,
        active: row.active !== false,
        updatedAt: now,
      }
    );
    return;
  }

  await InstagramRadarProfileModel.create({
    id: uuidv4(),
    handle: normalized.handle,
    venueId,
    active: true,
    consecutiveEmptyRuns: 0,
    lastScrapedAt: null,
    createdAt: now,
    updatedAt: now,
  });
}