import { parseApiFootballExtraLeagueIds } from './apiFootballEnv';

/** IDs API-Football — competições nacionais brasileiras (plano gratuito). */
export const API_FOOTBALL_DEFAULT_LEAGUE_IDS = [
  71, // Brasileirão Série A
  72, // Brasileirão Série B
  75, // Brasileirão Série C
  76, // Brasileirão Série D
  73, // Copa do Brasil
  606, // Campeonato Baiano
] as const;

export const API_FOOTBALL_LEAGUE_LABELS: Record<number, string> = {
  71: 'Brasileirão Série A',
  72: 'Brasileirão Série B',
  75: 'Brasileirão Série C',
  76: 'Brasileirão Série D',
  73: 'Copa do Brasil',
  606: 'Campeonato Baiano',
};

export function resolveApiFootballLeagueIds(env: NodeJS.ProcessEnv = process.env): number[] {
  const extras = parseApiFootballExtraLeagueIds(env);
  const merged = [...API_FOOTBALL_DEFAULT_LEAGUE_IDS, ...extras];
  return [...new Set(merged)];
}

/** Temporada API-Sports — campeonatos brasileiros usam o ano civil da edição. */
export function resolveApiFootballSeasonForDate(fromYmd: string): number {
  const year = Number(fromYmd.slice(0, 4));
  const month = Number(fromYmd.slice(5, 7));
  if (!Number.isFinite(year) || year < 2000) return new Date().getFullYear();
  if (month <= 2) return year - 1;
  return year;
}