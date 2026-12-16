import EventModel from '../../models/event';
import { upsertEventWithEnrichment } from '../events/eventIngestionService';
import InstagramStoryModel from '../../models/instagramStory';
import { formatYmdInBahia } from '../../utils/eventSchedule';
import { canRevertEventToPending } from '../eventRevertToPending';
import { instagramExternalIdFromMediaId } from '../events/instagramEventsCollectionDoc';

export type InstagramSourceEventSnapshotItem = {
  id: string;
  title: string;
  status: string;
  createdAt?: string;
  canRevertToPending: boolean;
};

export type InstagramSourceEventsTodaySnapshot = {
  username: string;
  dayYmd: string;
  total: number;
  counts: {
    pending: number;
    published: number;
    rejected: number;
    other: number;
  };
  items: InstagramSourceEventSnapshotItem[];
  /** Texto curto para o admin (sem Apify). */
  summaryMessage: string;
};

function normalizeUsername(raw: string): string {
  return raw.trim().replace(/^@+/, '').toLowerCase();
}

function emptySnapshot(username: string, dayYmd: string): InstagramSourceEventsTodaySnapshot {
  return {
    username,
    dayYmd,
    total: 0,
    counts: { pending: 0, published: 0, rejected: 0, other: 0 },
    items: [],
    summaryMessage: '',
  };
}

function isOnDay(iso: unknown, dayYmd: string): boolean {
  if (typeof iso !== 'string' || !iso.trim()) return false;
  return iso.startsWith(dayYmd);
}

export async function findInstagramSourceEventsForDay(
  rawUsername: string,
  dayYmd: string = formatYmdInBahia()
): Promise<InstagramSourceEventsTodaySnapshot> {
  const username = normalizeUsername(rawUsername);
  if (!username) return emptySnapshot('', dayYmd);

  const storyRows = await InstagramStoryModel.find({ username })
    .select('instagramMediaId')
    .lean();
  const mediaIds = storyRows
    .map((r) => String((r as Record<string, unknown>).instagramMediaId || ''))
    .filter(Boolean);

  const externalIds = mediaIds.map((id) => instagramExternalIdFromMediaId(id));
  const sourceFilter =
    externalIds.length > 0
      ? {
          $or: [
            { externalId: { $in: externalIds } },
            { sourceMediaId: { $in: mediaIds } },
            { sourceInstagramUsername: username },
          ],
        }
      : { source: 'instagram' };

  const rows = await EventModel.find(sourceFilter)
    .sort({ createdAt: -1, startDate: -1 })
    .limit(80)
    .lean();

  const items: InstagramSourceEventSnapshotItem[] = [];
  const counts = { pending: 0, published: 0, rejected: 0, other: 0 };

  for (const raw of rows) {
    const row = raw as Record<string, unknown>;
    const createdAt = row.createdAt as string | undefined;
    if (!isOnDay(createdAt, dayYmd)) continue;

    const status = String(row.status || '');
    const id = String(row.id || '');
    if (!id) continue;

    if (status === 'pending') counts.pending += 1;
    else if (status === 'published') counts.published += 1;
    else if (status === 'rejected') counts.rejected += 1;
    else counts.other += 1;

    items.push({
      id,
      title: String(row.title || 'Sem título'),
      status,
      createdAt,
      canRevertToPending: canRevertEventToPending(status),
    });
  }

  const total = items.length;
  let summaryMessage = '';
  if (total > 0) {
    const parts: string[] = [];
    if (counts.pending > 0) parts.push(`${counts.pending} pending`);
    if (counts.published > 0) parts.push(`${counts.published} publicado(s)`);
    if (counts.rejected > 0) parts.push(`${counts.rejected} recusado(s)`);
    summaryMessage = `Já existem ${total} evento(s) gerados hoje (${dayYmd}) para @${username}${
      parts.length ? `: ${parts.join(', ')}` : ''
    }. Não precisa coletar de novo no Apify só para revisar.`;
  }

  return {
    username,
    dayYmd,
    total,
    counts,
    items,
    summaryMessage,
  };
}

export async function revertInstagramSourceEventsToPendingForDay(
  rawUsername: string,
  dayYmd: string = formatYmdInBahia()
): Promise<{ revertedIds: string[]; skipped: number }> {
  const snapshot = await findInstagramSourceEventsForDay(rawUsername, dayYmd);
  const toRevert = snapshot.items.filter((i) => i.canRevertToPending);
  const updatedAt = new Date().toISOString();
  const revertedIds: string[] = [];

  for (const item of toRevert) {
    const existing = await EventModel.findOne({
      id: item.id,
      status: { $in: ['rejected', 'published'] },
    }).lean();
    if (!existing) continue;
    await upsertEventWithEnrichment(
      { ...(existing as Record<string, unknown>), status: 'pending', updatedAt },
      { bindToId: true, authoritative: true }
    );
    revertedIds.push(item.id);
  }

  return { revertedIds, skipped: toRevert.length - revertedIds.length };
}