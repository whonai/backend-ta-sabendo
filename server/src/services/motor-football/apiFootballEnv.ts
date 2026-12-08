export const ENV_API_FOOTBALL_KEY = 'API_FOOTBALL_KEY';
export const ENV_API_FOOTBALL_EXTRA_LEAGUE_IDS = 'API_FOOTBALL_EXTRA_LEAGUE_IDS';
export const API_FOOTBALL_BASE_URL = 'https://v3.football.api-sports.io';
export const API_FOOTBALL_TIMEZONE = 'America/Bahia';

export function getApiFootballApiKey(env: NodeJS.ProcessEnv = process.env): string {
  return env[ENV_API_FOOTBALL_KEY]?.trim() ?? '';
}

export function parseApiFootballExtraLeagueIds(env: NodeJS.ProcessEnv = process.env): number[] {
  const raw = env[ENV_API_FOOTBALL_EXTRA_LEAGUE_IDS]?.trim();
  if (!raw) return [];
  const ids: number[] = [];
  for (const part of raw.split(/[,\s]+/)) {
    const n = Number(part.trim());
    if (Number.isFinite(n) && n > 0) ids.push(Math.floor(n));
  }
  return [...new Set(ids)];
}

export function assertApiFootballKeyConfigured(env: NodeJS.ProcessEnv = process.env): string {
  const key = getApiFootballApiKey(env);
  if (!key) {
    throw new Error(
      `${ENV_API_FOOTBALL_KEY} não configurada — cadastre no .env local e no GitHub Actions (Secrets).`
    );
  }
  return key;
}

export type ApiFootballRuntimeStatus = {
  configured: boolean;
  extraLeagueIds: number[];
};

export function getApiFootballRuntimeStatus(env: NodeJS.ProcessEnv = process.env): ApiFootballRuntimeStatus {
  return {
    configured: Boolean(getApiFootballApiKey(env)),
    extraLeagueIds: parseApiFootballExtraLeagueIds(env),
  };
}