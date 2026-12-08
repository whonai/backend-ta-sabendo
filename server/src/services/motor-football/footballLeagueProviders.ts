import { API_FOOTBALL_LEAGUE_LABELS } from './apiFootballLeagues';

/** Estratégia de coleta por ID de liga (mesmos IDs usados no ingest legado). */
export type FootballLeagueFetchStrategy = 'api_ninjas_brasileirao' | 'espn_scoreboard' | 'fbf_baiano';

export const FOOTBALL_LEAGUE_FETCH_STRATEGY: Record<number, FootballLeagueFetchStrategy> = {
  71: 'api_ninjas_brasileirao',
  72: 'espn_scoreboard',
  75: 'espn_scoreboard',
  76: 'espn_scoreboard',
  73: 'espn_scoreboard',
  606: 'fbf_baiano',
};

/** Slugs do endpoint público ESPN (`site.web.api.espn.com`). */
export const ESPN_LEAGUE_SLUG_BY_ID: Record<number, string> = {
  71: 'bra.1',
  72: 'bra.2',
  75: 'bra.3',
  76: 'bra.4',
  73: 'bra.copa_do_brazil',
};

export function resolveFootballLeagueFetchStrategy(leagueId: number): FootballLeagueFetchStrategy {
  return FOOTBALL_LEAGUE_FETCH_STRATEGY[leagueId] ?? 'espn_scoreboard';
}

export function resolveEspnLeagueSlug(leagueId: number): string {
  const slug = ESPN_LEAGUE_SLUG_BY_ID[leagueId];
  if (!slug) {
    throw new Error(
      `Liga ${leagueId} (${API_FOOTBALL_LEAGUE_LABELS[leagueId] ?? 'desconhecida'}) sem slug ESPN configurado`
    );
  }
  return slug;
}