import type { ApiFootballFixtureResponseItem } from './apiFootballTypes';
import {
  API_FOOTBALL_HTTP_MAX_ATTEMPTS,
  API_FOOTBALL_RETRY_BASE_DELAY_MS,
  apiFootballHttpAbortSignal,
  isApiFootballRetryableHttpStatus,
  isApiFootballTransientFetchError,
  parseRetryAfterMs,
} from './apiFootballHttpPolicy';
import { getApiNinjasApiKey } from './apiFootballEnv';
import { stableNumericFixtureId } from './footballFixtureId';
import { sleepMs } from './apiFootballSleep';
import { resolveApiNinjasMatchKickoff } from './apiNinjasMatchKickoff';

const API_NINJAS_SOCCER_MATCHES_URL = 'https://api.api-ninjas.com/v1/soccermatches';
const API_NINJAS_BRASILEIRAO_LEAGUE = 'brasileirao';
const API_NINJAS_PAGE_SIZE = 50;
const API_NINJAS_INTER_PAGE_DELAY_MS = 400;

export type ApiNinjasSoccerMatch = {
  game_id: string;
  league: string;
  season: number;
  round?: string | null;
  date: string;
  start_time: string | null;
  status: string;
  home_team: { team_id?: string; name: string; abbreviation?: string };
  away_team: { team_id?: string; name: string; abbreviation?: string };
  venue?: {
    name?: string | null;
    city?: string | null;
    state?: string | null;
    country?: string | null;
  };
};

function mapNinjasStatusToShort(status: string): string {
  const s = status.trim().toLowerCase();
  if (s === 'final') return 'FT';
  if (s === 'canceled' || s === 'cancelled') return 'CANC';
  if (s === 'postponed') return 'PST';
  if (s === 'in_progress') return 'LIVE';
  if (s === 'suspended') return 'ABD';
  if (s === 'delayed') return 'TBD';
  return 'NS';
}

export function mapApiNinjasMatchToFixture(
  match: ApiNinjasSoccerMatch,
  leagueId: number,
  leagueName: string
): ApiFootballFixtureResponseItem {
  const gameId =
    match.game_id?.trim() ||
    `${match.home_team?.name}-${match.away_team?.name}-${match.start_time ?? match.date}`;
  const kickoff = resolveApiNinjasMatchKickoff(match);
  return {
    timeTbd: kickoff.timeTbd,
    fixture: {
      id: stableNumericFixtureId(`ninjas:${gameId}`),
      date: kickoff.startIso,
      timestamp: Number.isFinite(kickoff.startMs) ? Math.floor(kickoff.startMs / 1000) : 0,
      status: { short: mapNinjasStatusToShort(match.status) },
      venue: {
        name: match.venue?.name ?? undefined,
        city: match.venue?.city ?? undefined,
      },
    },
    league: {
      id: leagueId,
      name: leagueName,
      season: match.season,
      round: match.round ?? undefined,
    },
    teams: {
      home: { id: 0, name: match.home_team?.name?.trim() || 'Mandante' },
      away: { id: 0, name: match.away_team?.name?.trim() || 'Visitante' },
    },
  };
}

async function fetchNinjasPage(
  params: URLSearchParams,
  apiKey: string
): Promise<{ status: number; headers: Headers; body: unknown }> {
  const url = `${API_NINJAS_SOCCER_MATCHES_URL}?${params.toString()}`;
  const res = await fetch(url, {
    method: 'GET',
    headers: { 'X-Api-Key': apiKey },
    signal: apiFootballHttpAbortSignal(),
  });
  const body = (await res.json()) as unknown;
  return { status: res.status, headers: res.headers, body };
}

function matchYmdInRange(match: ApiNinjasSoccerMatch, fromYmd: string, toYmd: string): boolean {
  const day = match.date?.slice(0, 10);
  if (!day || day.length !== 10) {
    const start = match.start_time?.slice(0, 10);
    if (!start) return false;
    return start >= fromYmd && start <= toYmd;
  }
  return day >= fromYmd && day <= toYmd;
}

export type FetchBrasileiraoFromNinjasResult = {
  fixtures: ApiFootballFixtureResponseItem[];
  apiRequests: number;
};

export async function fetchBrasileiraoFixturesFromApiNinjas(params: {
  fromYmd: string;
  toYmd: string;
  season: number;
  leagueId: number;
  leagueName: string;
  apiKey?: string;
}): Promise<FetchBrasileiraoFromNinjasResult> {
  const apiKey = params.apiKey ?? getApiNinjasApiKey();
  if (!apiKey) {
    throw new Error('API_NINJAS_KEY não configurada');
  }

  const fixtures: ApiFootballFixtureResponseItem[] = [];
  let offset = 0;
  let apiRequests = 0;
  let lastError: Error | null = null;

  for (;;) {
    let page: ApiNinjasSoccerMatch[] | null = null;

    for (let attempt = 1; attempt <= API_FOOTBALL_HTTP_MAX_ATTEMPTS; attempt += 1) {
      apiRequests += 1;
      const qs = new URLSearchParams({
        league: API_NINJAS_BRASILEIRAO_LEAGUE,
        season: String(params.season),
        offset: String(offset),
      });

      try {
        const { status, headers, body } = await fetchNinjasPage(qs, apiKey);
        if (status === 429 || isApiFootballRetryableHttpStatus(status)) {
          if (attempt < API_FOOTBALL_HTTP_MAX_ATTEMPTS) {
            const waitMs = parseRetryAfterMs(headers) ?? API_FOOTBALL_RETRY_BASE_DELAY_MS;
            await sleepMs(waitMs);
            continue;
          }
          throw new Error(`API Ninjas HTTP ${status}`);
        }
        if (!status || status < 200 || status >= 300) {
          const errMsg =
            body && typeof body === 'object' && 'error' in body
              ? String((body as { error?: unknown }).error)
              : `HTTP ${status}`;
          throw new Error(`API Ninjas: ${errMsg}`);
        }

        if (!Array.isArray(body)) {
          throw new Error('API Ninjas: resposta inesperada (não é array)');
        }
        page = body as ApiNinjasSoccerMatch[];
        break;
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

    if (!page || page.length === 0) break;

    for (const match of page) {
      if (!matchYmdInRange(match, params.fromYmd, params.toYmd)) continue;
      fixtures.push(mapApiNinjasMatchToFixture(match, params.leagueId, params.leagueName));
    }

    if (page.length < API_NINJAS_PAGE_SIZE) break;
    offset += API_NINJAS_PAGE_SIZE;
    await sleepMs(API_NINJAS_INTER_PAGE_DELAY_MS);
  }

  return { fixtures, apiRequests };
}