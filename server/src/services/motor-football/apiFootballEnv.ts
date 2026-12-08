export const ENV_API_FOOTBALL_KEY = 'API_FOOTBALL_KEY';
export const ENV_API_NINJAS_KEY = 'API_NINJAS_KEY';
export const ENV_API_FOOTBALL_EXTRA_LEAGUE_IDS = 'API_FOOTBALL_EXTRA_LEAGUE_IDS';
export const API_FOOTBALL_TIMEZONE = 'America/Bahia';

/** @deprecated Coleta usa API Ninjas + ESPN + FBF; mantido só para migração de env. */
export function getApiFootballApiKey(env: NodeJS.ProcessEnv = process.env): string {
  return env[ENV_API_FOOTBALL_KEY]?.trim() ?? '';
}

export function getApiNinjasApiKey(env: NodeJS.ProcessEnv = process.env): string {
  return env[ENV_API_NINJAS_KEY]?.trim() ?? '';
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

/** Coleta gratuita: Ninjas (Série A) + ESPN + FBF — não exige chave paga. */
export function assertApiFootballKeyConfigured(_env: NodeJS.ProcessEnv = process.env): string {
  return getApiNinjasApiKey(_env);
}

export type ApiFootballRuntimeStatus = {
  configured: boolean;
  apiNinjasConfigured: boolean;
  extraLeagueIds: number[];
};

export function getApiFootballRuntimeStatus(env: NodeJS.ProcessEnv = process.env): ApiFootballRuntimeStatus {
  const apiNinjasConfigured = Boolean(getApiNinjasApiKey(env));
  return {
    configured: true,
    apiNinjasConfigured,
    extraLeagueIds: parseApiFootballExtraLeagueIds(env),
  };
}