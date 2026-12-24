import pLimit from 'p-limit';
import EventModel from '../../models/event';
import { attachResolvedArtistsToEventDraft } from './attachResolvedArtistsToEventDraft';
import { shouldExtractArtistsWithGemini } from './resolveIngestEventArtists';

const GEMINI_ARTISTS_SOURCES = new Set([
  'sympla',
  'ingresse',
  'bilheteria_digital',
  'pida',
]);

export type ReprocessGeminiEventArtistsOptions = {
  limit?: number;
  dryRun?: boolean;
  concurrency?: number;
};

export type ReprocessGeminiEventArtistsResult = {
  scanned: number;
  eligible: number;
  updated: number;
  geminiCalls: number;
  clearedArtists: number;
};

export async function reprocessGeminiEventArtists(
  options: ReprocessGeminiEventArtistsOptions = {}
): Promise<ReprocessGeminiEventArtistsResult> {
  const limit = Math.min(Math.max(options.limit ?? 5_000, 1), 50_000);
  const concurrency = Math.min(Math.max(options.concurrency ?? 3, 1), 8);
  const dryRun = options.dryRun === true;

  const rows = await EventModel.find({
    source: { $in: [...GEMINI_ARTISTS_SOURCES] },
    description: { $exists: true, $nin: ['', null] },
  })
    .select({ id: 1, title: 1, description: 1, venueName: 1, artists: 1, source: 1, category: 1 })
    .limit(limit)
    .lean()
    .exec();

  let eligible = 0;
  let updated = 0;
  let geminiCalls = 0;
  let clearedArtists = 0;

  const runLimit = pLimit(concurrency);

  await Promise.all(
    rows.map((row) =>
      runLimit(async () => {
        const doc = row as Record<string, unknown>;
        const description = String(doc.description || '').trim();
        if (!description) return;

        if (!shouldExtractArtistsWithGemini(doc.artists, description)) {
          return;
        }
        eligible += 1;

        const draft: Record<string, unknown> = {
          title: doc.title,
          description: doc.description,
          venueName: doc.venueName,
          artists: doc.artists,
        };

        const before = JSON.stringify(doc.artists ?? null);
        const { geminiUsed } = await attachResolvedArtistsToEventDraft(draft, {
          rawArtists: doc.artists,
          rawArtistsOnly: true,
        });
        if (geminiUsed) geminiCalls += 1;

        const after = JSON.stringify(draft.artists ?? null);
        if (before === after) return;

        updated += 1;
        if (!draft.artists) clearedArtists += 1;

        if (dryRun) return;

        const update: Record<string, unknown> = { updatedAt: new Date().toISOString() };
        if (draft.artists) {
          await EventModel.updateOne(
            { id: doc.id },
            { $set: { ...update, artists: draft.artists } }
          );
        } else {
          await EventModel.updateOne({ id: doc.id }, { $set: update, $unset: { artists: '' } });
        }
      })
    )
  );

  return {
    scanned: rows.length,
    eligible,
    updated,
    geminiCalls,
    clearedArtists,
  };
}