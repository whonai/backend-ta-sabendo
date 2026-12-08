import { invalidatePublicEventsListCache } from '../events/publicEventsListCache';
import { resolveSescAdapters } from './adapters/registry';
import { isDateWithinSescWindow, sescCollectWindow } from './sescIngestWindow';
import { mapSescEventToEventDraft } from './mapSescEventToEventDoc';
import type { SescRegionalCollectResult, SescNormalizedEvent } from './types';
import {
  upsertSescEventsToMongo,
  type SescMongoUpsertResult,
} from './upsertSescEvents';

export type SescCollectBatchSummary = {
  fromYmd: string;
  toYmd: string;
  regionals: SescRegionalCollectResult[];
  mongo: SescMongoUpsertResult;
};

function isFutureEvent(when: Date): boolean {
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  return when.getTime() >= startOfToday.getTime();
}

export async function runSescCollectBatch(
  env: NodeJS.ProcessEnv = process.env
): Promise<SescCollectBatchSummary> {
  const window = sescCollectWindow();
  const adapters = resolveSescAdapters(env);
  const nowIso = new Date().toISOString();
  const regionals: SescRegionalCollectResult[] = [];
  const drafts: Record<string, unknown>[] = [];

  try {
    for (const adapter of adapters) {
      let fetched = 0;
      let accepted = 0;
      let skipped = 0;
      let errors = 0;
      let events: SescNormalizedEvent[] = [];

      try {
        events = await adapter.collectEvents();
        fetched = events.length;
      } catch (err: unknown) {
        errors += 1;
        const message = err instanceof Error ? err.message : String(err);
        console.error(`[collect:sesc] falha regional ${adapter.uf}: ${message}`);
        regionals.push({
          uf: adapter.uf,
          label: adapter.label,
          fetched: 0,
          accepted: 0,
          skipped: 0,
          errors,
        });
        continue;
      }

      for (const event of events) {
        if (!isFutureEvent(event.date) || !isDateWithinSescWindow(event.date, window)) {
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

      regionals.push({
        uf: adapter.uf,
        label: adapter.label,
        fetched,
        accepted,
        skipped,
        errors,
      });

      console.log(
        `[collect:sesc] ${adapter.uf} fetched=${fetched} accepted=${accepted} skipped=${skipped} errors=${errors}`
      );
    }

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