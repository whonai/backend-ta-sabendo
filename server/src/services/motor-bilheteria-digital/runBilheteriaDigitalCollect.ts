import { invalidatePublicEventsListCache } from '../events/publicEventsListCache';
import {
  ingestCollectWindow,
  isEventDateInIngestCollectRange,
} from '../events/ingestCollectHorizon';
import { touchBilheteriaDigitalMongoLastSeen } from './bilheteriaDigitalMongoDetailCache';
import { collectBilheteriaDigitalEvents } from './collectBilheteriaDigitalEvents';
import { mapBilheteriaDigitalEventToEventDraft } from './mapBilheteriaDigitalEventToEventDoc';
import { resolveBilheteriaDigitalCollectUfs } from './resolveBilheteriaDigitalCollectUfs';
import {
  upsertBilheteriaDigitalEventsToMongo,
  type BilheteriaDigitalMongoUpsertResult,
} from './upsertBilheteriaDigitalEvents';

export type BilheteriaDigitalCollectSummary = {
  fromYmd: string;
  toYmd: string;
  ufs: string[];
  listed: number;
  fetched: number;
  accepted: number;
  skipped: number;
  errors: number;
  mongo: BilheteriaDigitalMongoUpsertResult;
};

export async function runBilheteriaDigitalCollectBatch(
  env: NodeJS.ProcessEnv = process.env
): Promise<BilheteriaDigitalCollectSummary> {
  const window = ingestCollectWindow();
  const ufs = resolveBilheteriaDigitalCollectUfs(env);
  console.log(
    `[collect:bilheteria_digital] UFs=${ufs.join(',')} filtro datas America/Bahia >= ${window.fromYmd} e <= ${window.toYmd} (45d)`
  );

  const nowIso = new Date().toISOString();
  let listed = 0;
  let fetched = 0;
  let accepted = 0;
  let skipped = 0;
  let errors = 0;
  const drafts: Record<string, unknown>[] = [];

  const dryRun = env.BILHETERIA_DIGITAL_DRY_RUN?.trim() === '1';

  try {
    const collected = await collectBilheteriaDigitalEvents(ufs, { dryRun, env });
    listed = collected.listed;
    fetched = collected.events.length;
    errors = collected.detailErrors;
    if (collected.detailSkippedComplete > 0) {
      console.log(
        `[collect:bilheteria_digital] detail-cache: ${collected.detailSkippedComplete} evento(s) completo(s) no Mongo — sem fetch de detalhe`
      );
    }

    for (const event of collected.events) {
      if (!isEventDateInIngestCollectRange(event.date, window)) {
        skipped += 1;
        continue;
      }

      try {
        const mapped = await mapBilheteriaDigitalEventToEventDraft(event, nowIso);
        if (mapped.outcome === 'skipped') {
          skipped += 1;
          if (mapped.skipReason) {
            console.warn(
              `[collect:bilheteria_digital] skip ${event.externalId}: ${mapped.skipReason}`
            );
          }
          continue;
        }
        accepted += 1;
        drafts.push(mapped.draft);
      } catch (err: unknown) {
        errors += 1;
        skipped += 1;
        const message = err instanceof Error ? err.message : String(err);
        console.warn(
          `[collect:bilheteria_digital] erro ao mapear ${event.externalId}: ${message}`
        );
      }
    }

    if (dryRun) {
      console.log(`[collect:bilheteria_digital] DRY_RUN=1 — ${drafts.length} rascunho(s):`);
      console.log(JSON.stringify(drafts, null, 2));
      return {
        fromYmd: window.fromYmd,
        toYmd: window.toYmd,
        ufs,
        listed,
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
        ? await upsertBilheteriaDigitalEventsToMongo(drafts)
        : {
            upserted: 0,
            modified: 0,
            matched: 0,
            savedPublished: 0,
            savedPendingLocation: 0,
            skipped: 0,
          };

    if (collected.touchedCompleteExternalIds.length > 0) {
      const touch = await touchBilheteriaDigitalMongoLastSeen(collected.touchedCompleteExternalIds, {
        nowIso,
      });
      mongo.modified += touch.modified;
    }

    console.log(
      `[collect:bilheteria_digital] listados=${listed} fetched=${fetched} accepted=${accepted} skipped=${skipped} errors=${errors}`
    );
    console.log(
      `[collect:bilheteria_digital] upsert=${mongo.upserted} modified=${mongo.modified} published=${mongo.savedPublished}`
    );

    return {
      fromYmd: window.fromYmd,
      toYmd: window.toYmd,
      ufs,
      listed,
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