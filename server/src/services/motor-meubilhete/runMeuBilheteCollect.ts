import { invalidatePublicEventsListCache } from '../events/publicEventsListCache';
import {
  ingestCollectWindow,
  isEventScheduleInIngestCollectHorizon,
} from '../events/ingestCollectHorizon';
import { collectIgnoreCacheFromEnv } from '../../utils/collectIgnoreCache';
import { collectMeuBilheteEvents } from './collectMeuBilheteEvents';
import { touchMeuBilheteMongoLastSeen } from './meuBilheteMongoDetailCache';
import { mapMeuBilheteEventToEventDraft } from './mapMeuBilheteEventToEventDoc';
import { resolveMeuBilheteCollectLocationFilter } from './resolveMeuBilheteCollectFilters';
import {
  upsertMeuBilheteEventsToMongo,
  type MeuBilheteMongoUpsertResult,
} from './upsertMeuBilheteEvents';

export type MeuBilheteCollectSummary = {
  fromYmd: string;
  toYmd: string;
  ufs: string[];
  cities: string[];
  listed: number;
  fetched: number;
  accepted: number;
  skipped: number;
  errors: number;
  usedPlaywrightFallback: boolean;
  mongo: MeuBilheteMongoUpsertResult;
};

export async function runMeuBilheteCollectBatch(
  env: NodeJS.ProcessEnv = process.env
): Promise<MeuBilheteCollectSummary> {
  const window = ingestCollectWindow();
  const filter = resolveMeuBilheteCollectLocationFilter(env);
  const ufs = filter.ufs;
  const cities = filter.citySlugs;
  console.log(
    `[collect:meubilhete] filtros UF=${ufs.length ? ufs.join(',') : '(todas)'} cidades=${cities.length ? cities.join(',') : '(todas)'} datas America/Bahia >= ${window.fromYmd} e <= ${window.toYmd} (45d + em andamento)`
  );

  const nowIso = new Date().toISOString();
  let listed = 0;
  let fetched = 0;
  let accepted = 0;
  let skipped = 0;
  let errors = 0;
  const drafts: Record<string, unknown>[] = [];

  const dryRun = env.MEUBILHETE_DRY_RUN?.trim() === '1';
  const ignoreDetailCache = collectIgnoreCacheFromEnv(env, ['MEUBILHETE_IGNORE_CACHE']);

  try {
    const collected = await collectMeuBilheteEvents({
      dryRun,
      env,
      ignoreDetailCache,
    });
    listed = collected.listed;
    fetched = collected.events.length;
    errors = collected.priceErrors;
    if (collected.detailSkippedFresh > 0) {
      console.log(
        `[collect:meubilhete] detail-cache: ${collected.detailSkippedFresh} evento(s) completo(s) <24h no Mongo — sem re-fetch de preços`
      );
    }
    if (collected.usedPlaywrightFallback) {
      console.log(
        '[collect:meubilhete] coleta via Crawlee/Playwright (interceptação passiva / HTML embutido)'
      );
    }

    for (const event of collected.events) {
      if (
        !isEventScheduleInIngestCollectHorizon(event.date, event.endDate, {
          fromYmd: window.fromYmd,
          toYmd: window.toYmd,
        })
      ) {
        skipped += 1;
        continue;
      }

      try {
        const mapped = await mapMeuBilheteEventToEventDraft(event, nowIso);
        if (mapped.outcome === 'skipped') {
          skipped += 1;
          if (mapped.skipReason) {
            console.warn(`[collect:meubilhete] skip ${event.externalId}: ${mapped.skipReason}`);
          }
          continue;
        }
        accepted += 1;
        drafts.push(mapped.draft);
      } catch (err: unknown) {
        errors += 1;
        skipped += 1;
        const message = err instanceof Error ? err.message : String(err);
        console.warn(`[collect:meubilhete] erro ao mapear ${event.externalId}: ${message}`);
      }
    }

    if (dryRun) {
      console.log(`[collect:meubilhete] DRY_RUN=1 — ${drafts.length} rascunho(s):`);
      console.log(JSON.stringify(drafts, null, 2));
      return {
        fromYmd: window.fromYmd,
        toYmd: window.toYmd,
        ufs,
        cities,
        listed,
        fetched,
        accepted,
        skipped,
        errors,
        usedPlaywrightFallback: collected.usedPlaywrightFallback,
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
        ? await upsertMeuBilheteEventsToMongo(drafts)
        : {
            upserted: 0,
            modified: 0,
            matched: 0,
            savedPublished: 0,
            savedPendingLocation: 0,
            skipped: 0,
          };

    if (collected.touchedCompleteExternalIds.length > 0) {
      const touch = await touchMeuBilheteMongoLastSeen(collected.touchedCompleteExternalIds, {
        nowIso,
      });
      mongo.modified += touch.modified;
    }

    console.log(
      `[collect:meubilhete] listados=${listed} fetched=${fetched} accepted=${accepted} skipped=${skipped} errors=${errors}`
    );
    console.log(
      `[collect:meubilhete] upsert=${mongo.upserted} modified=${mongo.modified} published=${mongo.savedPublished}`
    );

    return {
      fromYmd: window.fromYmd,
      toYmd: window.toYmd,
      ufs,
      cities,
      listed,
      fetched,
      accepted,
      skipped,
      errors,
      usedPlaywrightFallback: collected.usedPlaywrightFallback,
      mongo,
    };
  } finally {
    invalidatePublicEventsListCache();
  }
}