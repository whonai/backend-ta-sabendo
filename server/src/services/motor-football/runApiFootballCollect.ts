import { addDaysToYmd, formatYmdInBahia } from '../../utils/eventSchedule';
import { PUBLIC_EVENTS_TAB_HORIZON_DAYS } from '../events/publicEventsListPagination';
import { fetchLeagueFixturesInRange } from './apiFootballClient';
import { API_FOOTBALL_INTER_LEAGUE_DELAY_MS } from './apiFootballHttpPolicy';
import { sleepMs } from './apiFootballSleep';
import { getApiNinjasApiKey } from './apiFootballEnv';
import {
  API_FOOTBALL_LEAGUE_LABELS,
  resolveApiFootballLeagueIds,
  resolveApiFootballSeasonForDate,
} from './apiFootballLeagues';
import { isApiFootballFixtureIngestEligible } from './fixtureIngestEligibility';
import { mapFixtureToEventDraft } from './mapFixtureToEventDoc';
import {
  upsertApiFootballEventsToMongo,
  type ApiFootballMongoUpsertResult,
} from './upsertApiFootballEvents';
import { invalidatePublicEventsListCache } from '../events/publicEventsListCache';
import { backfillFutureApiFootballTimeTbd } from './backfillApiFootballTimeTbd';

export type ApiFootballLeagueCollectResult = {
  leagueId: number;
  leagueLabel: string;
  fixturesFetched: number;
  mapped: number;
  skipped: number;
  apiRequests: number;
};

export type ApiFootballCollectBatchSummary = {
  fromYmd: string;
  toYmd: string;
  season: number;
  leagues: ApiFootballLeagueCollectResult[];
  mongo: ApiFootballMongoUpsertResult;
};

export async function runApiFootballCollectBatch(
  env: NodeJS.ProcessEnv = process.env
): Promise<ApiFootballCollectBatchSummary> {
  const apiKey = getApiNinjasApiKey(env) || undefined;
  const fromYmd = formatYmdInBahia(new Date());
  const toYmd = addDaysToYmd(fromYmd, PUBLIC_EVENTS_TAB_HORIZON_DAYS);
  const season = resolveApiFootballSeasonForDate(fromYmd);
  const leagueIds = resolveApiFootballLeagueIds(env);
  const nowIso = new Date().toISOString();

  const leagues: ApiFootballLeagueCollectResult[] = [];
  const drafts: Record<string, unknown>[] = [];

  try {
    for (let index = 0; index < leagueIds.length; index += 1) {
      const leagueId = leagueIds[index]!;
      if (index > 0) {
        await sleepMs(API_FOOTBALL_INTER_LEAGUE_DELAY_MS);
      }

      const leagueLabel = API_FOOTBALL_LEAGUE_LABELS[leagueId] ?? `Liga ${leagueId}`;
      const fetchResult = await fetchLeagueFixturesInRange({
        leagueId,
        season,
        fromYmd,
        toYmd,
        apiKey,
      });

      let mapped = 0;
      let skipped = 0;

      for (const fixture of fetchResult.fixtures) {
        if (!isApiFootballFixtureIngestEligible(fixture)) {
          skipped += 1;
          continue;
        }

        try {
          const mappedDoc = mapFixtureToEventDraft(fixture, nowIso);
          if (mappedDoc.outcome === 'skipped') {
            skipped += 1;
            if (mappedDoc.skipReason) {
              console.warn(
                `[collect:football] skip fixture=${fixture.fixture?.id}: ${mappedDoc.skipReason}`
              );
            }
            continue;
          }
          mapped += 1;
          drafts.push(mappedDoc.draft);
        } catch (err: unknown) {
          skipped += 1;
          const message = err instanceof Error ? err.message : String(err);
          console.warn(
            `[collect:football] erro ao mapear fixture=${fixture.fixture?.id}: ${message}`
          );
        }
      }

      leagues.push({
        leagueId,
        leagueLabel,
        fixturesFetched: fetchResult.fixtures.length,
        mapped,
        skipped,
        apiRequests: fetchResult.apiRequests,
      });

      console.log(
        `[collect:football] liga=${leagueId} fixtures=${fetchResult.fixtures.length} mapeados=${mapped} skipped=${skipped}`
      );
      if (fetchResult.fixtures.length === 0 && leagueId !== 606) {
        console.log(
          `[collect:football] liga=${leagueId} sem jogos na janela ${fromYmd}→${toYmd} (entressafra ou agenda ainda não publicada)`
        );
      }
    }

    const mongo = await upsertApiFootballEventsToMongo(drafts);

    try {
      const timeTbdBackfill = await backfillFutureApiFootballTimeTbd();
      if (timeTbdBackfill.updated > 0) {
        console.log(
          `[collect:football] backfill timeTbd: scanned=${timeTbdBackfill.scanned} updated=${timeTbdBackfill.updated}`
        );
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      console.warn(`[collect:football] backfill timeTbd ignorado: ${message}`);
    }

    return {
      fromYmd,
      toYmd,
      season,
      leagues,
      mongo,
    };
  } finally {
    invalidatePublicEventsListCache();
  }
}