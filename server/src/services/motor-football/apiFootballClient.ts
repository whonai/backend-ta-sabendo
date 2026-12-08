import { API_FOOTBALL_LEAGUE_LABELS } from './apiFootballLeagues';
import { fetchBrasileiraoFixturesFromApiNinjas } from './apiNinjasSoccerClient';
import { fetchEspnLeagueFixturesInRange } from './espnSoccerClient';
import { fetchFbfBaianoFixturesInRange } from './fbfBaianoScraper';
import { resolveFootballLeagueFetchStrategy } from './footballLeagueProviders';
import { getApiNinjasApiKey } from './apiFootballEnv';
import type { ApiFootballFixturesApiResponse } from './apiFootballTypes';

export type FetchLeagueFixturesParams = {
  leagueId: number;
  season: number;
  fromYmd: string;
  toYmd: string;
  apiKey?: string;
};

export type FetchLeagueFixturesResult = {
  leagueId: number;
  fixtures: ApiFootballFixturesApiResponse['response'];
  apiRequests: number;
};

export async function fetchLeagueFixturesInRange(
  params: FetchLeagueFixturesParams
): Promise<FetchLeagueFixturesResult> {
  const leagueLabel = API_FOOTBALL_LEAGUE_LABELS[params.leagueId] ?? `Liga ${params.leagueId}`;
  const strategy = resolveFootballLeagueFetchStrategy(params.leagueId);

  if (strategy === 'api_ninjas_brasileirao') {
    const ninjasKey = params.apiKey ?? getApiNinjasApiKey();
    if (ninjasKey) {
      try {
        const ninjas = await fetchBrasileiraoFixturesFromApiNinjas({
          fromYmd: params.fromYmd,
          toYmd: params.toYmd,
          season: params.season,
          leagueId: params.leagueId,
          leagueName: leagueLabel,
          apiKey: ninjasKey,
        });
        return {
          leagueId: params.leagueId,
          fixtures: ninjas.fixtures,
          apiRequests: ninjas.apiRequests,
        };
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        console.warn(
          `[collect:football] API Ninjas liga=${params.leagueId} falhou — fallback ESPN bra.1 (${message})`
        );
      }
    } else {
      console.warn(
        `[collect:football] API_NINJAS_KEY ausente — usando ESPN bra.1 para liga ${params.leagueId}`
      );
    }

    const espnFallback = await fetchEspnLeagueFixturesInRange({
      leagueId: params.leagueId,
      leagueName: leagueLabel,
      season: params.season,
      fromYmd: params.fromYmd,
      toYmd: params.toYmd,
    });
    return {
      leagueId: params.leagueId,
      fixtures: espnFallback.fixtures,
      apiRequests: espnFallback.apiRequests,
    };
  }

  if (strategy === 'fbf_baiano') {
    const fbf = await fetchFbfBaianoFixturesInRange({
      leagueId: params.leagueId,
      leagueName: leagueLabel,
      season: params.season,
      fromYmd: params.fromYmd,
      toYmd: params.toYmd,
    });
    return {
      leagueId: params.leagueId,
      fixtures: fbf.fixtures,
      apiRequests: fbf.apiRequests,
    };
  }

  if (strategy === 'espn_scoreboard') {
    const espn = await fetchEspnLeagueFixturesInRange({
      leagueId: params.leagueId,
      leagueName: leagueLabel,
      season: params.season,
      fromYmd: params.fromYmd,
      toYmd: params.toYmd,
    });
    return {
      leagueId: params.leagueId,
      fixtures: espn.fixtures,
      apiRequests: espn.apiRequests,
    };
  }

  throw new Error(`Estratégia de coleta não implementada para liga ${params.leagueId}`);
}