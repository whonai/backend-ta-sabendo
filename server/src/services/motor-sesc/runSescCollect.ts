import { invalidatePublicEventsListCache } from '../events/publicEventsListCache';
import { resolveSescAdapters } from './adapters/registry';
import { isSescEventInCollectRange, sescCollectWindow } from './sescIngestWindow';
import { mapSescEventToEventDraft } from './mapSescEventToEventDoc';
import type {
  SescRegionalAdapter,
  SescRegionalCollectResult,
  SescNormalizedEvent,
} from './types';
import {
  upsertSescEventsToMongo,
  type SescMongoUpsertResult,
} from './upsertSescEvents';

/** Máximo de regionais coletando em paralelo (evita timeout e sobrecarga nos portais). */
export const SESC_COLLECT_REGIONAL_CONCURRENCY = 2;

export type SescCollectBatchSummary = {
  fromYmd: string;
  toYmd: string;
  regionals: SescRegionalCollectResult[];
  mongo: SescMongoUpsertResult;
};

type RegionalFetchBundle = {
  order: number;
  adapter: SescRegionalAdapter;
  events: SescNormalizedEvent[];
  fetchError: boolean;
};

async function fetchSescRegionalEvents(
  adapter: SescRegionalAdapter
): Promise<{ events: SescNormalizedEvent[]; fetchError: boolean }> {
  try {
    const events = await adapter.collectEvents();
    return { events, fetchError: false };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[collect:sesc] falha regional ${adapter.uf}: ${message}`);
    return { events: [], fetchError: true };
  }
}

async function runRegionalFetchPool(
  adapters: SescRegionalAdapter[],
  concurrency: number
): Promise<RegionalFetchBundle[]> {
  const bundles: RegionalFetchBundle[] = new Array(adapters.length);
  let nextIndex = 0;

  async function worker(): Promise<void> {
    for (;;) {
      const order = nextIndex;
      nextIndex += 1;
      if (order >= adapters.length) return;
      const adapter = adapters[order]!;
      const { events, fetchError } = await fetchSescRegionalEvents(adapter);
      bundles[order] = { order, adapter, events, fetchError };
    }
  }

  const workers = Math.min(Math.max(1, concurrency), adapters.length);
  await Promise.all(Array.from({ length: workers }, () => worker()));
  return bundles;
}

function mapRegionalEventsToDrafts(
  bundle: RegionalFetchBundle,
  window: ReturnType<typeof sescCollectWindow>,
  nowIso: string
): { regional: SescRegionalCollectResult; drafts: Record<string, unknown>[] } {
  const { adapter, events, fetchError } = bundle;
  let fetched = events.length;
  let accepted = 0;
  let skipped = 0;
  let errors = fetchError ? 1 : 0;
  const drafts: Record<string, unknown>[] = [];

  if (fetchError) {
    return {
      regional: {
        uf: adapter.uf,
        label: adapter.label,
        fetched: 0,
        accepted: 0,
        skipped: 0,
        errors,
      },
      drafts,
    };
  }

  for (const event of events) {
    if (!isSescEventInCollectRange(event.date, window)) {
      skipped += 1;
      continue;
    }

    try {
      const mapped = mapSescEventToEventDraft(event, nowIso);
      if (mapped.outcome === 'skipped') {
        skipped += 1;
        if (mapped.skipReason) {
          console.warn(`[collect:sesc] skip ${event.externalId}: ${mapped.skipReason}`);
        }
        continue;
      }
      accepted += 1;
      drafts.push(mapped.draft);
    } catch (err: unknown) {
      errors += 1;
      skipped += 1;
      const message = err instanceof Error ? err.message : String(err);
      console.warn(`[collect:sesc] erro ao mapear ${event.externalId}: ${message}`);
    }
  }

  console.log(
    `[collect:sesc] ${adapter.uf} fetched=${fetched} accepted=${accepted} skipped=${skipped} errors=${errors}`
  );

  return {
    regional: {
      uf: adapter.uf,
      label: adapter.label,
      fetched,
      accepted,
      skipped,
      errors,
    },
    drafts,
  };
}

export async function runSescCollectBatch(
  env: NodeJS.ProcessEnv = process.env
): Promise<SescCollectBatchSummary> {
  const window = sescCollectWindow();
  console.log(
    `[collect:sesc] filtro datas America/Bahia >= ${window.fromYmd} e <= ${window.toYmd} (45d)`
  );
  const adapters = resolveSescAdapters(env);
  const nowIso = new Date().toISOString();
  const bundles = await runRegionalFetchPool(adapters, SESC_COLLECT_REGIONAL_CONCURRENCY);

  const regionals: SescRegionalCollectResult[] = [];
  const drafts: Record<string, unknown>[] = [];

  for (const bundle of bundles) {
    if (!bundle) continue;
    const mapped = mapRegionalEventsToDrafts(bundle, window, nowIso);
    regionals.push(mapped.regional);
    drafts.push(...mapped.drafts);
  }

  try {
    const mongo =
      drafts.length > 0
        ? await upsertSescEventsToMongo(drafts)
        : {
            upserted: 0,
            modified: 0,
            matched: 0,
            savedPublished: 0,
            savedPendingLocation: 0,
            skipped: 0,
          };

    return {
      fromYmd: window.fromYmd,
      toYmd: window.toYmd,
      regionals,
      mongo,
    };
  } finally {
    invalidatePublicEventsListCache();
  }
}