import { invalidatePublicEventsListCache } from '../events/publicEventsListCache';
import {
  ingestCollectWindow,
  isEventDateInIngestCollectRange,
} from '../events/ingestCollectHorizon';
import { collectPidaEvents } from './collectPidaEvents';
import { mapPidaEventToEventDraft } from './mapPidaEventToEventDoc';
import { upsertPidaEventsToMongo, type PidaMongoUpsertResult } from './upsertPidaEvents';

export type PidaCollectSummary = {
  fromYmd: string;
  toYmd: string;
  fetched: number;
  accepted: number;
  skipped: number;
  errors: number;
  mongo: PidaMongoUpsertResult;
};

export async function runPidaCollectBatch(
  env: NodeJS.ProcessEnv = process.env
): Promise<PidaCollectSummary> {
  const window = ingestCollectWindow();
  console.log(
    `[collect:pida] filtro datas America/Bahia >= ${window.fromYmd} e <= ${window.toYmd} (45d)`
  );

  const nowIso = new Date().toISOString();
  let fetched = 0;
  let accepted = 0;
  let skipped = 0;
  let errors = 0;
  const drafts: Record<string, unknown>[] = [];

  try {
    const events = await collectPidaEvents();
    fetched = events.length;

    for (const event of events) {
      if (!isEventDateInIngestCollectRange(event.date, window)) {
        skipped += 1;
        continue;
      }

      try {
        const mapped = await mapPidaEventToEventDraft(event, nowIso);
        if (mapped.outcome === 'skipped') {
          skipped += 1;
          if (mapped.skipReason) {
            console.warn(`[collect:pida] skip ${event.externalId}: ${mapped.skipReason}`);
          }
          continue;
        }
        accepted += 1;
        drafts.push(mapped.draft);
      } catch (err: unknown) {
        errors += 1;
        skipped += 1;
        const message = err instanceof Error ? err.message : String(err);
        console.warn(`[collect:pida] erro ao mapear ${event.externalId}: ${message}`);
      }
    }

    const dryRun = env.PIDA_DRY_RUN?.trim() === '1';
    if (dryRun) {
      console.log(`[collect:pida] DRY_RUN=1 — ${drafts.length} rascunho(s):`);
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
        ? await upsertPidaEventsToMongo(drafts)
        : {
            upserted: 0,
            modified: 0,
            matched: 0,
            savedPublished: 0,
            savedPendingLocation: 0,
            skipped: 0,
          };

    console.log(
      `[collect:pida] fetched=${fetched} accepted=${accepted} skipped=${skipped} errors=${errors}`
    );
    console.log(
      `[collect:pida] upsert=${mongo.upserted} modified=${mongo.modified} published=${mongo.savedPublished}`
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