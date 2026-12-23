import { invalidatePublicEventsListCache } from '../events/publicEventsListCache';
import {
  ingestCollectWindow,
  isEventDateInIngestCollectRange,
} from '../events/ingestCollectHorizon';
import { touchIngresseMongoLastSeen } from './ingresseMongoDetailCache';
import { collectIngresseEvents } from './collectIngresseEvents';
import { mapIngresseEventToEventDraft } from './mapIngresseEventToEventDoc';
import { resolveIngresseCollectScopes, resolveIngresseCollectUfs } from './resolveIngresseCollectScopes';
import { upsertIngresseEventsToMongo, type IngresseMongoUpsertResult } from './upsertIngresseEvents';

export type IngresseCollectSummary = {
  fromYmd: string;
  toYmd: string;
  ufs: string[];
  scopes: string[];
  listed: number;
  fetched: number;
  accepted: number;
  skipped: number;
  errors: number;
  mongo: IngresseMongoUpsertResult;
};

export async function runIngresseCollectBatch(
  env: NodeJS.ProcessEnv = process.env
): Promise<IngresseCollectSummary> {
  const window = ingestCollectWindow();
  const ufs = resolveIngresseCollectUfs(env);
  const scopes = resolveIngresseCollectScopes(env).map((s) => s.label);
  console.log(
    `[collect:ingresse] UFs=${ufs.join(',')} escopos=${scopes.length} filtro datas America/Bahia >= ${window.fromYmd} e <= ${window.toYmd} (45d)`
  );

  const nowIso = new Date().toISOString();
  let listed = 0;
  let fetched = 0;
  let accepted = 0;
  let skipped = 0;
  let errors = 0;
  const drafts: Record<string, unknown>[] = [];

  const dryRun = env.INGRESSE_DRY_RUN?.trim() === '1';

  try {
    const collected = await collectIngresseEvents({ dryRun, env });
    listed = collected.listed;
    fetched = collected.events.length;
    errors = collected.detailErrors;
    if (collected.detailSkippedComplete > 0) {
      console.log(
        `[collect:ingresse] detail-cache: ${collected.detailSkippedComplete} evento(s) completo(s) no Mongo — sem reprocessamento`
      );
    }

    for (const event of collected.events) {
      if (!isEventDateInIngestCollectRange(event.date, window)) {
        skipped += 1;
        continue;
      }

      try {
        const mapped = await mapIngresseEventToEventDraft(event, nowIso);
        if (mapped.outcome === 'skipped') {
          skipped += 1;
          if (mapped.skipReason) {
            console.warn(`[collect:ingresse] skip ${event.externalId}: ${mapped.skipReason}`);
          }
          continue;
        }
        accepted += 1;
        drafts.push(mapped.draft);
      } catch (err: unknown) {
        errors += 1;
        skipped += 1;
        const message = err instanceof Error ? err.message : String(err);
        console.warn(`[collect:ingresse] erro ao mapear ${event.externalId}: ${message}`);
      }
    }

    if (dryRun) {
      console.log(`[collect:ingresse] DRY_RUN=1 — ${drafts.length} rascunho(s):`);
      console.log(JSON.stringify(drafts, null, 2));
      return {
        fromYmd: window.fromYmd,
        toYmd: window.toYmd,
        ufs,
        scopes,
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
        ? await upsertIngresseEventsToMongo(drafts)
        : {
            upserted: 0,
            modified: 0,
            matched: 0,
            savedPublished: 0,
            savedPendingLocation: 0,
            skipped: 0,
          };

    if (collected.touchedCompleteExternalIds.length > 0) {
      const touch = await touchIngresseMongoLastSeen(collected.touchedCompleteExternalIds, {
        nowIso,
      });
      mongo.modified += touch.modified;
    }

    console.log(
      `[collect:ingresse] listados=${listed} fetched=${fetched} accepted=${accepted} skipped=${skipped} errors=${errors}`
    );
    console.log(
      `[collect:ingresse] upsert=${mongo.upserted} modified=${mongo.modified} published=${mongo.savedPublished}`
    );

    return {
      fromYmd: window.fromYmd,
      toYmd: window.toYmd,
      ufs,
      scopes,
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