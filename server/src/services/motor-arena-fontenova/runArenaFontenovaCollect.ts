import { invalidatePublicEventsListCache } from '../events/publicEventsListCache';
import {
  ingestCollectWindow,
  isEventDateInIngestCollectRange,
} from '../events/ingestCollectHorizon';
import { collectArenaFontenovaEvents } from './collectArenaFontenovaEvents';
import { mapArenaFontenovaEventToEventDraft } from './mapArenaFontenovaEventToEventDoc';
import {
  upsertArenaFontenovaEventsToMongo,
  type ArenaFontenovaMongoUpsertResult,
} from './upsertArenaFontenovaEvents';

export type ArenaFontenovaCollectSummary = {
  fromYmd: string;
  toYmd: string;
  fetched: number;
  accepted: number;
  skipped: number;
  errors: number;
  mongo: ArenaFontenovaMongoUpsertResult;
};

export async function runArenaFontenovaCollectBatch(
  env: NodeJS.ProcessEnv = process.env
): Promise<ArenaFontenovaCollectSummary> {
  const window = ingestCollectWindow();
  console.log(
    `[collect:arena-fontenova] filtro datas America/Bahia >= ${window.fromYmd} e <= ${window.toYmd} (45d)`
  );

  const nowIso = new Date().toISOString();
  let fetched = 0;
  let accepted = 0;
  let skipped = 0;
  let errors = 0;
  const drafts: Record<string, unknown>[] = [];

  try {
    const events = await collectArenaFontenovaEvents();
    fetched = events.length;

    for (const event of events) {
      if (!isEventDateInIngestCollectRange(event.date, window)) {
        skipped += 1;
        continue;
      }

      try {
        const mapped = mapArenaFontenovaEventToEventDraft(event, nowIso);
        if (mapped.outcome === 'skipped') {
          skipped += 1;
          if (mapped.skipReason) {
            console.warn(`[collect:arena-fontenova] skip ${event.externalId}: ${mapped.skipReason}`);
          }
          continue;
        }
        accepted += 1;
        drafts.push(mapped.draft);
      } catch (err: unknown) {
        errors += 1;
        skipped += 1;
        const message = err instanceof Error ? err.message : String(err);
        console.warn(`[collect:arena-fontenova] erro ao mapear ${event.externalId}: ${message}`);
      }
    }

    const dryRun = env.ARENA_FONTENOVA_DRY_RUN?.trim() === '1';
    if (dryRun) {
      console.log(`[collect:arena-fontenova] DRY_RUN=1 — ${drafts.length} rascunho(s):`);
      console.log(JSON.stringify(drafts, null, 2));
      return {
        fromYmd: window.fromYmd,
        toYmd: window.toYmd,
        fetched,
        accepted,
        skipped,
        errors,
        mongo: {
          upserted: 0,
          modified: 0,
          matched: 0,
          savedPublished: 0,
          savedPendingLocation: 0,
          skipped: 0,
        },
      };
    }

    const mongo =
      drafts.length > 0
        ? await upsertArenaFontenovaEventsToMongo(drafts)
        : {
            upserted: 0,
            modified: 0,
            matched: 0,
            savedPublished: 0,
            savedPendingLocation: 0,
            skipped: 0,
          };

    console.log(
      `[collect:arena-fontenova] fetched=${fetched} accepted=${accepted} skipped=${skipped} errors=${errors}`
    );
    console.log(
      `[collect:arena-fontenova] upsert=${mongo.upserted} modified=${mongo.modified} published=${mongo.savedPublished}`
    );

    return {
      fromYmd: window.fromYmd,
      toYmd: window.toYmd,
      fetched,
      accepted,
      skipped,
      errors,
      mongo,
    };
  } finally {
    invalidatePublicEventsListCache();
  }
}