import { invalidatePublicEventsListCache } from '../events/publicEventsListCache';
import {
  ingestCollectWindow,
  isEventDateInIngestCollectRange,
} from '../events/ingestCollectHorizon';
import { touchShotgunMongoLastSeen } from './shotgunMongoDetailCache';
import { collectShotgunEvents } from './collectShotgunEvents';
import { mapShotgunEventToEventDraft } from './mapShotgunEventToEventDoc';
import { resolveShotgunCollectCities } from './resolveShotgunCollectCities';
import { upsertShotgunEventsToMongo, type ShotgunMongoUpsertResult } from './upsertShotgunEvents';

export type ShotgunCollectSummary = {
  fromYmd: string;
  toYmd: string;
  cities: string[];
  listed: number;
  fetched: number;
  accepted: number;
  skipped: number;
  errors: number;
  challengeErrors: number;
  mongo: ShotgunMongoUpsertResult;
};

export async function runShotgunCollectBatch(
  env: NodeJS.ProcessEnv = process.env
): Promise<ShotgunCollectSummary> {
  const window = ingestCollectWindow();
  const cities = resolveShotgunCollectCities(env);
  console.log(
    `[collect:shotgun] cidades=${cities.join(',')} filtro datas America/Bahia >= ${window.fromYmd} e <= ${window.toYmd} (45d)`
  );

  const nowIso = new Date().toISOString();
  let listed = 0;
  let fetched = 0;
  let accepted = 0;
  let skipped = 0;
  let errors = 0;
  let challengeErrors = 0;
  const drafts: Record<string, unknown>[] = [];

  const dryRun = env.SHOTGUN_DRY_RUN?.trim() === '1';

  try {
    const collected = await collectShotgunEvents(cities, { dryRun, env });
    listed = collected.listed;
    fetched = collected.events.length;
    errors = collected.detailErrors;
    challengeErrors = collected.challengeErrors;
    if (collected.detailSkippedComplete > 0) {
      console.log(
        `[collect:shotgun] detail-cache: ${collected.detailSkippedComplete} evento(s) completo(s) no Mongo — sem fetch de detalhe`
      );
    }

    for (const event of collected.events) {
      if (!isEventDateInIngestCollectRange(event.date, window)) {
        skipped += 1;
        continue;
      }

      try {
        const mapped = await mapShotgunEventToEventDraft(event, nowIso);
        if (mapped.outcome === 'skipped') {
          skipped += 1;
          if (mapped.skipReason) {
            console.warn(`[collect:shotgun] skip ${event.externalId}: ${mapped.skipReason}`);
          }
          continue;
        }
        accepted += 1;
        drafts.push(mapped.draft);
      } catch (err: unknown) {
        errors += 1;
        skipped += 1;
        const message = err instanceof Error ? err.message : String(err);
        console.warn(`[collect:shotgun] erro ao mapear ${event.externalId}: ${message}`);
      }
    }

    if (dryRun) {
      console.log(`[collect:shotgun] DRY_RUN=1 — ${drafts.length} rascunho(s):`);
      console.log(JSON.stringify(drafts, null, 2));
      return {
        fromYmd: window.fromYmd,
        toYmd: window.toYmd,
        cities,
        listed,
        fetched,
        accepted,
        skipped,
        errors,
        challengeErrors,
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
        ? await upsertShotgunEventsToMongo(drafts)
        : {
            upserted: 0,
            modified: 0,
            matched: 0,
            savedPublished: 0,
            savedPendingLocation: 0,
            skipped: 0,
          };

    if (collected.touchedCompleteExternalIds.length > 0) {
      const touch = await touchShotgunMongoLastSeen(collected.touchedCompleteExternalIds, {
        nowIso,
      });
      mongo.modified += touch.modified;
    }

    console.log(
      `[collect:shotgun] listados=${listed} fetched=${fetched} accepted=${accepted} skipped=${skipped} errors=${errors}`
    );
    console.log(
      `[collect:shotgun] upsert=${mongo.upserted} modified=${mongo.modified} published=${mongo.savedPublished}`
    );

    return {
      fromYmd: window.fromYmd,
      toYmd: window.toYmd,
      cities,
      listed,
      fetched,
      accepted,
      skipped,
      errors,
      challengeErrors,
      mongo,
    };
  } finally {
    invalidatePublicEventsListCache();
  }
}