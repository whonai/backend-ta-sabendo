import {
  SHOTGUN_DEFAULT_BRAZIL_CITY_SLUGS,
  SHOTGUN_UF_CITY_SLUGS,
  type ShotgunCitySlug,
} from './shotgunConstants';

const BRAZIL_UF_SET = new Set(Object.keys(SHOTGUN_UF_CITY_SLUGS));

function normalizeCityToken(token: string): string {
  return token
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, '-');
}

/**
 * Cidades da execução:
 * - `SHOTGUN_CITIES=salvador,sao-paulo` → slugs explícitos
 * - `SHOTGUN_UFS=BA,SP` → união dos slugs mapeados por UF
 * - sem env → `SHOTGUN_DEFAULT_BRAZIL_CITY_SLUGS` (Brasil inteiro)
 */
export function resolveShotgunCollectCities(env: NodeJS.ProcessEnv = process.env): ShotgunCitySlug[] {
  const fromCities = env.SHOTGUN_CITIES?.trim();
  const fromUfs = env.SHOTGUN_UFS?.trim();

  const slugs = new Set<string>();

  if (fromCities) {
    for (const part of fromCities.split(/[,;\s]+/)) {
      const slug = normalizeCityToken(part);
      if (slug) slugs.add(slug);
    }
  }

  if (fromUfs) {
    for (const part of fromUfs.split(/[,;\s]+/)) {
      const uf = part.trim().toUpperCase();
      if (!BRAZIL_UF_SET.has(uf)) continue;
      for (const citySlug of SHOTGUN_UF_CITY_SLUGS[uf] ?? []) {
        slugs.add(citySlug);
      }
    }
  }

  if (slugs.size > 0) {
    return [...slugs];
  }

  return [...SHOTGUN_DEFAULT_BRAZIL_CITY_SLUGS];
}

/** Entrada do workflow_dispatch (`cities` e `ufs` separados por vírgula). */
export function resolveShotgunCollectCitiesFromWorkflowInput(input: {
  cities?: string;
  ufs?: string;
}): ShotgunCitySlug[] {
  const env: NodeJS.ProcessEnv = { ...process.env };
  if (input.cities?.trim()) env.SHOTGUN_CITIES = input.cities.trim();
  if (input.ufs?.trim()) env.SHOTGUN_UFS = input.ufs.trim();
  return resolveShotgunCollectCities(env);
}