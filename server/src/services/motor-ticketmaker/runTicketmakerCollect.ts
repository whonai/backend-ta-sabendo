import pLimit from 'p-limit';
import { invalidatePublicEventsListCache } from '../events/publicEventsListCache';
import {
  ingestCollectWindow,
  isEventDateInIngestCollectRange,
} from '../events/ingestCollectHorizon';
import { collectTicketmakerEventDetails } from './collectTicketmakerEventDetails';
import { discoverTicketmakerListings } from './discoverTicketmakerListings';
import { describeTicketmakerFetchError } from './ticketmakerHttp';
import { findTicketmakerMongoSnapshots } from './findTicketmakerMongoFreshSkip';
import { loadTicketmakerCheckpoint, saveTicketmakerCheckpoint } from './ticketmakerCheckpoint';
import { logTicketmakerIngestError } from './ticketmakerIngestLog';
import { mapTicketmakerEventToEventDraft } from './mapTicketmakerEventToEventDoc';
import {
  upsertTicketmakerEventsToMongo,
  type TicketmakerMongoUpsertResult,
} from './upsertTicketmakerEvents';
import { listMissingEventPublishFields } from '../events/validateEventForPublish';
import {
  emptyTicketmakerDiscardCounts,
  type TicketmakerCollectDiscardCounts,
} from './ticketmakerCollectDiscard';
import { collectIgnoreCacheFromEnv } from '../../utils/collectIgnoreCache';

export type TicketmakerJobStatus = 'ok' | 'partial' | 'degraded';

export type TicketmakerCollectSummary = {
  status: TicketmakerJobStatus;
  durationMs: number;
  discovered: number;
  skippedUnchanged: number;
  fetched: number;
  created: number;
  updated: number;
  errors: number;
  partial: boolean;
  fromYmd: string;
  toYmd: string;
  accepted: number;
  skipped: number;
  discard: TicketmakerCollectDiscardCounts;
  mongo: TicketmakerMongoUpsertResult;
  checkpointNextIndex: number;
};

export type RunTicketmakerCollectOptions = {
  env?: NodeJS.ProcessEnv;
  limit?: number;
  concurrency?: number;
  dryRun?: boolean;
  maxPages?: number;
  maxEventsPerRun?: number;
  maxDurationMs?: number;
  forceRefresh?: boolean;
};

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.floor(n);
}

function resolveRunOptions(env: NodeJS.ProcessEnv, overrides?: RunTicketmakerCollectOptions) {
  return {
    limit: overrides?.limit ?? parsePositiveInt(env.TICKETMAKER_LIMIT, Number.POSITIVE_INFINITY),
    concurrency:
      overrides?.concurrency ??
      parsePositiveInt(env.TICKETMAKER_CONCURRENCY ?? env.CONCURRENCY, 4),
    dryRun:
      overrides?.dryRun === true ||
      env.TICKETMAKER_DRY_RUN?.trim() === '1' ||
      env.DRY_RUN?.trim() === '1',
    maxPages: overrides?.maxPages ?? parsePositiveInt(env.TICKETMAKER_MAX_PAGES, 1),
    maxEventsPerRun:
      overrides?.maxEventsPerRun ?? parsePositiveInt(env.TICKETMAKER_MAX_EVENTS_PER_RUN, 250),
    maxDurationMs:
      overrides?.maxDurationMs ??
      parsePositiveInt(env.TICKETMAKER_MAX_DURATION_MS ?? env.MAX_DURATION_MS, 240_000),
    forceRefresh:
      overrides?.forceRefresh === true ||
      collectIgnoreCacheFromEnv(env, ['TICKETMAKER_IGNORE_CACHE', 'FORCE_REFRESH']),
  };
}

export async function runTicketmakerCollectBatch(
  overrides?: RunTicketmakerCollectOptions
): Promise<TicketmakerCollectSummary> {
  const env = overrides?.env ?? process.env;
  const options = resolveRunOptions(env, overrides);
  const started = Date.now();
  const window = ingestCollectWindow();
  const nowIso = new Date().toISOString();
  const deadlineAt = started + options.maxDurationMs;

  let discovered = 0;
  let skippedUnchanged = 0;
  let fetched = 0;
  let errors = 0;
  let accepted = 0;
  let skipped = 0;
  const discard = emptyTicketmakerDiscardCounts();
  let partial = false;

  const emptyMongo: TicketmakerMongoUpsertResult = {
    upserted: 0,
    modified: 0,
    matched: 0,
    savedPublished: 0,
    savedPendingLocation: 0,
    skipped: 0,
  };

  try {
    if (options.forceRefresh) {
      console.log(
        '[collect:ticketmaker] ignore_cache ativo — reprocessando detalhes (sem pular contentHash).'
      );
    }

    let stubs: Awaited<ReturnType<typeof discoverTicketmakerListings>>['stubs'] = [];
    try {
      const discovery = await discoverTicketmakerListings({ maxPages: options.maxPages });
      stubs = discovery.stubs;
      errors += discovery.errors;
    } catch (err: unknown) {
      errors += 1;
      const message = describeTicketmakerFetchError(err);
      logTicketmakerIngestError({
        stage: 'discover',
        errorCode: 'discover_failed',
        message,
      });
    }

    discovered = stubs.length;
    if (discovered === 0) {
      return {
        status: 'degraded',
        durationMs: Date.now() - started,
        discovered: 0,
        skippedUnchanged: 0,
        fetched: 0,
        created: 0,
        updated: 0,
        errors,
        partial: false,
        fromYmd: window.fromYmd,
        toYmd: window.toYmd,
        accepted: 0,
        skipped: 0,
        discard: { ...discard },
        mongo: emptyMongo,
        checkpointNextIndex: 0,
      };
    }

    const snapshots = options.dryRun
      ? new Map()
      : await findTicketmakerMongoSnapshots(
          stubs.map((s) => s.externalId),
          {
            onWarning: (message) => console.warn(message),
          }
        );

    const toFetch = stubs.filter((stub) => {
      if (options.forceRefresh) return true;
      const snap = snapshots.get(stub.externalId);
      if (!snap) return true;
      if (snap.contentHash && snap.contentHash === stub.contentHash && snap.hasArtists) {
        skippedUnchanged += 1;
        return false;
      }
      return true;
    });

    let worklist = toFetch;
    if (Number.isFinite(options.limit)) {
      worklist = worklist.slice(0, options.limit);
    }
    if (worklist.length > options.maxEventsPerRun) {
      worklist = worklist.slice(0, options.maxEventsPerRun);
      partial = true;
    }

    const checkpoint = options.dryRun ? null : await loadTicketmakerCheckpoint();
    const startIndex =
      checkpoint?.partial === true ? Math.max(0, checkpoint.nextDetailIndex) : 0;

    if (env.TICKETMAKER_SIMULATE_BAD_URL?.trim() === '1' && worklist.length > 0) {
      worklist = [
        {
          ...worklist[0]!,
          externalId: 'sim-bad-url',
          canonicalUrl: 'https://vendas.ticketmaker.com.br/evento/invalid-timeout/0-0',
          contentHash: 'sim-bad',
        },
        ...worklist,
      ];
    }

    const detailResult = await collectTicketmakerEventDetails(worklist, {
      concurrency: options.concurrency,
      deadlineMs: deadlineAt - Date.now(),
      startIndex,
      onProgress: async (index) => {
        if (options.dryRun) return;
        if (index % 12 !== 0) return;
        await saveTicketmakerCheckpoint({ nextDetailIndex: index, partial: true });
      },
    });

    fetched = detailResult.fetched;
    errors += detailResult.errors;
    partial = partial || detailResult.partial;
    discard.filteredCity += detailResult.discard.filteredCity;
    discard.restrictedFromListing += detailResult.discard.restrictedFromListing;

    if (!options.dryRun) {
      await saveTicketmakerCheckpoint({
        nextDetailIndex: detailResult.nextIndex,
        partial: detailResult.partial,
      });
    }

    const mapLimit = pLimit(options.concurrency);
    const drafts: Record<string, unknown>[] = [];

    await Promise.all(
      detailResult.events.map((event) =>
        mapLimit(async () => {
          if (!isEventDateInIngestCollectRange(event.date, window)) {
            skipped += 1;
            discard.outOfCollectWindow += 1;
            return;
          }
          try {
            const mapped = await mapTicketmakerEventToEventDraft(event, nowIso);
            if (mapped.outcome === 'skipped') {
              skipped += 1;
              discard.mapSkipped += 1;
              if (mapped.skipReason) {
                console.warn(`[collect:ticketmaker] skip ${event.externalId}: ${mapped.skipReason}`);
              }
              return;
            }
            if (options.dryRun) {
              const missing = listMissingEventPublishFields(mapped.draft);
              if (missing.length > 0) {
                errors += 1;
                logTicketmakerIngestError({
                  stage: 'map',
                  errorCode: 'contract_invalid',
                  externalId: event.externalId,
                  sourceUrl: event.sourceUrl,
                  message: `missing: ${missing.join(',')}`,
                });
                return;
              }
            }
            accepted += 1;
            drafts.push(mapped.draft);
          } catch (err: unknown) {
            errors += 1;
            skipped += 1;
            discard.mapSkipped += 1;
            const message = err instanceof Error ? err.message : String(err);
            logTicketmakerIngestError({
              stage: 'map',
              errorCode: 'map_failed',
              externalId: event.externalId,
              sourceUrl: event.sourceUrl,
              message,
            });
          }
        })
      )
    );

    if (options.dryRun) {
      console.log(`[collect:ticketmaker] DRY_RUN — ${drafts.length} documento(s) válidos`);
      if (drafts[0]) console.log(JSON.stringify(drafts[0], null, 2));
      return {
        status: errors > 0 ? 'degraded' : 'ok',
        durationMs: Date.now() - started,
        discovered,
        skippedUnchanged,
        fetched,
        created: 0,
        updated: 0,
        errors,
        partial,
        fromYmd: window.fromYmd,
        toYmd: window.toYmd,
        accepted,
        skipped,
        discard: { ...discard },
        mongo: emptyMongo,
        checkpointNextIndex: detailResult.nextIndex,
      };
    }

    const mongo =
      drafts.length > 0
        ? await upsertTicketmakerEventsToMongo(drafts, { concurrency: options.concurrency })
        : emptyMongo;

    const status: TicketmakerJobStatus = partial ? 'partial' : errors > 0 ? 'degraded' : 'ok';

    return {
      status,
      durationMs: Date.now() - started,
      discovered,
      skippedUnchanged,
      fetched,
      created: mongo.upserted,
      updated: mongo.modified,
      errors,
      partial,
      fromYmd: window.fromYmd,
      toYmd: window.toYmd,
      accepted,
      skipped,
      discard: { ...discard },
      mongo,
      checkpointNextIndex: detailResult.nextIndex,
    };
  } finally {
    invalidatePublicEventsListCache();
  }
}