import type { SymplaMotorPackage } from './symplaMotorEventTypes';

const ENV_CITY_KEYS = ['CITY', 'SYMPLA_CITY', 'SYMPPLA_CITY_SLUG'] as const;

function explicitCityFromEnv(env: NodeJS.ProcessEnv): string {
  for (const key of ENV_CITY_KEYS) {
    const value = env[key]?.trim();
    if (value) return value;
  }
  return '';
}

/**
 * TIER + CITY vazio → lista do tier; CITY explícito → só essa cidade; senão fallback do motor.
 */
export function resolveSymplaCollectCitySlugs(
  motor: SymplaMotorPackage,
  env: NodeJS.ProcessEnv = process.env
): string[] {
  const cityExplicit = explicitCityFromEnv(env);
  if (cityExplicit) return [cityExplicit];

  const tierList = motor.resolveCitySlugsForTier(env);
  if (tierList && tierList.length > 0) return tierList;

  return [motor.resolveCitySlugFromEnvOrArgv()];
}