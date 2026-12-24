import pLimit from 'p-limit';
import EventModel from '../../models/event';
import { attachResolvedArtistsToEventDraft } from './attachResolvedArtistsToEventDraft';

export type ReprocessGeminiEventArtistsOptions = {
  /** Máximo de documentos; omita ou 0 para varrer toda a coleção. */
  limit?: number;
  dryRun?: boolean;
  concurrency?: number;
};

export type ReprocessGeminiEventArtistsResult = {
  scanned: number;
  updated: number;
  geminiCalls: number;
  clearedArtists: number;
  categoryUpdated: number;
};

export async function reprocessGeminiEventArtists(
  options: ReprocessGeminiEventArtistsOptions = {}
): Promise<ReprocessGeminiEventArtistsResult> {
  const limitOpt = options.limit ?? 0;
  const concurrency = Math.min(Math.max(options.concurrency ?? 3, 1), 8);
  const dryRun = options.dryRun === true;

  let query = EventModel.find({})
    .select({ id: 1, title: 1, description: 1, venueName: 1, artists: 1, category: 1 })
    .lean();

  if (limitOpt > 0) {
    query = query.limit(limitOpt);
  }

  const rows = await query.exec();

  let updated = 0;
  let geminiCalls = 0;
  let clearedArtists = 0;
  let categoryUpdated = 0;

  const runLimit = pLimit(concurrency);

  await Promise.all(
    rows.map((row) =>
      runLimit(async () => {
        const doc = row as Record<string, unknown>;

        const draft: Record<string, unknown> = {
          title: doc.title,
          description: doc.description,
          venueName: doc.venueName,
          artists: doc.artists,
          category: doc.category,
        };

        const beforeArtists = JSON.stringify(doc.artists ?? null);
        const beforeCategory = String(doc.category ?? '');

        const { geminiUsed } = await attachResolvedArtistsToEventDraft(draft, {
          rawArtists: doc.artists,
          rawArtistsOnly: true,
          forceGeminiEnrichment: true,
        });

        if (!geminiUsed) return;
        geminiCalls += 1;

        const afterArtists = JSON.stringify(draft.artists ?? null);
        const afterCategory = String(draft.category ?? '');
        const artistsChanged = beforeArtists !== afterArtists;
        const categoryChanged = beforeCategory !== afterCategory;
        if (!artistsChanged && !categoryChanged) return;

        updated += 1;
        if (artistsChanged && !draft.artists) clearedArtists += 1;
        if (categoryChanged) categoryUpdated += 1;

        if (dryRun) return;

        const update: Record<string, unknown> = { updatedAt: new Date().toISOString() };
        if (draft.category) {
          update.category = draft.category;
        }
        if (draft.artists) {
          await EventModel.updateOne(
            { id: doc.id },
            { $set: { ...update, artists: draft.artists } }
          );
        } else {
          await EventModel.updateOne(
            { id: doc.id },
            { $set: update, $unset: { artists: '' } }
          );
        }
      })
    )
  );

  return {
    scanned: rows.length,
    updated,
    geminiCalls,
    clearedArtists,
    categoryUpdated,
  };
}