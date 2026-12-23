import {
  INGRESSE_ALL_BRAZIL_UFS,
  type IngresseUf,
} from './ingresseConstants';
import type { IngresseSearchScope } from './types';

const UF_SET = new Set<string>(INGRESSE_ALL_BRAZIL_UFS);

function normalizeCityToken(token: string): string {
  return token
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, '-');
}

export function resolveIngresseCollectUfs(env: NodeJS.ProcessEnv = process.env): IngresseUf[] {
  const fromEnv = env.INGRESSE_UFS?.trim();
  if (fromEnv) {
    const parsed = fromEnv
      .split(/[,;\s]+/)
      .map((uf) => uf.trim().toUpperCase())
      .filter((uf) => UF_SET.has(uf));
    if (parsed.length > 0) {
      return parsed as IngresseUf[];
    }
  }
  return [...INGRESSE_ALL_BRAZIL_UFS];
}

function parseIngresseCities(env: NodeJS.ProcessEnv): string[] {
  const raw = env.INGRESSE_CITIES?.trim();
  if (!raw) return [];
  return [
    ...new Set(
      raw
        .split(/[,;\n]+/)
        .map((part) => normalizeCityToken(part))
        .filter(Boolean)
    ),
  ];
}

/**
 * Escopos de busca na API pública `event-search.ingresse.com`.
 * - Sem `INGRESSE_CITIES`: uma busca por UF (27 por padrão).
 * - Com `INGRESSE_CITIES`: combina cada cidade com as UFs resolvidas (`INGRESSE_UFS` ou 27).
 */
export function resolveIngresseCollectScopes(env: NodeJS.ProcessEnv = process.env): IngresseSearchScope[] {
  const ufs = resolveIngresseCollectUfs(env);
  const cities = parseIngresseCities(env);

  if (cities.length === 0) {
    return ufs.map((uf) => ({
      label: uf,
      stateUf: uf,
    }));
  }

  const scopes: IngresseSearchScope[] = [];
  for (const uf of ufs) {
    for (const city of cities) {
      scopes.push({
        label: `${city}@${uf}`,
        stateUf: uf,
        city,
      });
    }
  }
  return scopes;
}