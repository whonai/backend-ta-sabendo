import { formatYmdInBahia } from '../../utils/eventSchedule';
import type { ApiFootballFixtureResponseItem } from './apiFootballTypes';
import {
  API_FOOTBALL_HTTP_MAX_ATTEMPTS,
  API_FOOTBALL_RETRY_BASE_DELAY_MS,
  FOOTBALL_ESPN_INTER_DAY_DELAY_MS,
  apiFootballHttpAbortSignal,
  isApiFootballRetryableHttpStatus,
  isApiFootballTransientFetchError,
  parseRetryAfterMs,
} from './apiFootballHttpPolicy';
import { resolveEspnLeagueSlug } from './footballLeagueProviders';
import { stableNumericFixtureId } from './footballFixtureId';
import { sleepMs } from './apiFootballSleep';

const ESPN_SCOREBOARD_BASE = 'https://site.web.api.espn.com/apis/site/v2/sports/soccer';

type EspnScoreboardResponse = {
  leagues?: Array<{ calendar?: string[] }>;
  events?: EspnScoreboardEvent[];
};

type EspnScoreboardEvent = {
  id: string;
  date: string;
  name?: string;
  status?: { type?: { state?: string; completed?: boolean; shortDetail?: string } };
  venue?: { fullName?: string; address?: { city?: string } };
  competitions?: Array<{
    venue?: { fullName?: string; address?: { city?: string } };
    competitors?: Array<{
      homeAway?: string;
      team?: { displayName?: string; name?: string };
    }>;
  }>;
};

function ymdToEspnCompact(ymd: string): string {
  return ymd.replace(/-/g, '');
}

function mapEspnStateToShort(event: EspnScoreboardEvent): string {
  const state = event.status?.type?.state?.toLowerCase();
  const short = event.status?.type?.shortDetail?.trim().toUpperCase();
  if (short === 'F' || short === 'FT') return 'FT';
  if (state === 'post' || event.status?.type?.completed) return 'FT';
  if (state === 'in') return 'LIVE';
  if (state === 'pre') return 'NS';
  return 'NS';
}

export function mapEspnEventToFixture(
  event: EspnScoreboardEvent,
  leagueId: number,
  leagueName: string,
  season: number
): ApiFootballFixtureResponseItem {
  const competition = event.competitions?.[0];
  const competitors = competition?.competitors ?? [];
  const home =
    competitors.find((c) => c.homeAway === 'home')?.team?.displayName?.trim() ||
    competitors.find((c) => c.homeAway === 'home')?.team?.name?.trim() ||
    '';
  const away =
    competitors.find((c) => c.homeAway === 'away')?.team?.displayName?.trim() ||
    competitors.find((c) => c.homeAway === 'away')?.team?.name?.trim() ||
    '';

  const venue = competition?.venue ?? event.venue;
  const espnId = event.id?.trim() || event.name || `${home}-${away}-${event.date}`;
  const numericId = Number(espnId);
  const fixtureId = Number.isFinite(numericId)
    ? Math.floor(numericId)
    : stableNumericFixtureId(`espn:${espnId}`);

  const startMs = Date.parse(event.date);
  return {
    fixture: {
      id: fixtureId,
      date: event.date,
      timestamp: Number.isFinite(startMs) ? Math.floor(startMs / 1000) : 0,
      status: { short: mapEspnStateToShort(event) },
      venue: {
        name: venue?.fullName ?? undefined,
        city: venue?.address?.city ?? undefined,
      },
    },
    league: { id: leagueId, name: leagueName, season },
    teams: {
      home: { id: 0, name: home || 'Mandante' },
      away: { id: 0, name: away || 'Visitante' },
    },
  };
}

function calendarCompactDaysInRange(
  calendar: string[] | undefined,
  fromYmd: string,
  toYmd: string
): string[] {
  const days = new Set<string>();
  for (const iso of calendar ?? []) {
    const ymd = formatYmdInBahia(new Date(iso));
    if (ymd >= fromYmd && ymd <= toYmd) {
      days.add(ymdToEspnCompact(ymd));
    }
  }
  return [...days].sort();
}

async function fetchEspnScoreboardOnce(
  slug: string,
  datesCompact: string
): Promise<{ status: number; headers: Headers; body: EspnScoreboardResponse }> {
  const url = new URL(`${ESPN_SCOREBOARD_BASE}/${slug}/scoreboard`);
  url.searchParams.set('dates', datesCompact);
  url.searchParams.set('lang', 'pt');
  url.searchParams.set('region', 'br');

  const res = await fetch(url.toString(), {
    method: 'GET',
    signal: apiFootballHttpAbortSignal(),
  });
  const body = (await res.json()) as EspnScoreboardResponse;
  return { status: res.status, headers: res.headers, body };
}

async function fetchEspnScoreboardWithRetry(
  slug: string,
  datesCompact: string
): Promise<{ body: EspnScoreboardResponse; apiRequests: number }> {
  let lastError: Error | null = null;
  for (let attempt = 1; attempt <= API_FOOTBALL_HTTP_MAX_ATTEMPTS; attempt += 1) {
    try {
      const { status, headers, body } = await fetchEspnScoreboardOnce(slug, datesCompact);
      if (status === 429 || isApiFootballRetryableHttpStatus(status)) {
        if (attempt < API_FOOTBALL_HTTP_MAX_ATTEMPTS) {
          const waitMs = parseRetryAfterMs(headers) ?? API_FOOTBALL_RETRY_BASE_DELAY_MS;
          await sleepMs(waitMs);
          continue;
        }
        throw new Error(`ESPN HTTP ${status} (liga ${slug})`);
      }
      if (!status || status < 200 || status >= 300) {
        throw new Error(`ESPN HTTP ${status} (liga ${slug})`);
      }
      return { body, apiRequests: attempt };
    } catch (err: unknown) {
      lastError = err instanceof Error ? err : new Error(String(err));
      if (
        attempt < API_FOOTBALL_HTTP_MAX_ATTEMPTS &&
        isApiFootballTransientFetchError(lastError)
      ) {
        await sleepMs(API_FOOTBALL_RETRY_BASE_DELAY_MS);
        continue;
      }
      throw lastError;
    }
  }
  throw lastError ?? new Error(`ESPN falha após tentativas (liga ${slug})`);
}

export type FetchEspnLeagueFixturesResult = {
  fixtures: ApiFootballFixtureResponseItem[];
  apiRequests: number;
};

export async function fetchEspnLeagueFixturesInRange(params: {
  leagueId: number;
  leagueName: string;
  season: number;
  fromYmd: string;
  toYmd: string;
}): Promise<FetchEspnLeagueFixturesResult> {
  const slug = resolveEspnLeagueSlug(params.leagueId);
  const fixtures: ApiFootballFixtureResponseItem[] = [];
  let apiRequests = 0;

  const fromCompact = ymdToEspnCompact(params.fromYmd);
  const probe = await fetchEspnScoreboardWithRetry(slug, fromCompact);
  apiRequests += probe.apiRequests;

  const daySet = new Set(
    calendarCompactDaysInRange(probe.body.leagues?.[0]?.calendar, params.fromYmd, params.toYmd)
  );
  daySet.add(fromCompact);
  const days = [...daySet].sort();

  for (let i = 0; i < days.length; i += 1) {
    const day = days[i]!;
    const result =
      day === fromCompact ? probe : await fetchEspnScoreboardWithRetry(slug, day);
    if (day !== fromCompact) {
      apiRequests += result.apiRequests;
    }

    for (const event of result.body.events ?? []) {
      fixtures.push(
        mapEspnEventToFixture(event, params.leagueId, params.leagueName, params.season)
      );
    }

    if (i < days.length - 1) {
      await sleepMs(FOOTBALL_ESPN_INTER_DAY_DELAY_MS);
    }
  }

  return { fixtures, apiRequests };
}