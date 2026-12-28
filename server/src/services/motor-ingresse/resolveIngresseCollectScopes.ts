import {
  lookupTouristDistrictByCitySlug,
  lookupTouristDistrictByPlaceName,
} from '@ta-rolando/motor-sympla';
import {
  INGRESSE_ALL_BRAZIL_UFS,
  type IngresseUf,
} from './ingresseConstants';
import { SHOTGUN_UF_CITY_SLUGS } from '../motor-shotgun/shotgunConstants';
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

/** Vírgula/ponto-e-vírgula (não quebra nomes com espaço, ex. Feira de Santana). */
function splitLocationFilterTokens(raw: string | undefined): string[] {
  const trimmed = raw?.trim();
  if (!trimmed) return [];
  return trimmed
    .split(/[,;\n]+/)
    .map((part) => part.trim())
    .filter(Boolean);
}

function classifyLocationToken(
  token: string
): { kind: 'uf'; uf: IngresseUf } | { kind: 'city'; slug: string } | { kind: 'invalid' } {
  const upper = token.trim().toUpperCase();
  if (/^[A-Z]{2}$/.test(upper)) {
    // Duas letras é sigla: se não existe, é erro de digitação, não nome de cidade.
    return UF_SET.has(upper) ? { kind: 'uf', uf: upper as IngresseUf } : { kind: 'invalid' };
  }
  return { kind: 'city', slug: normalizeCityToken(token) };
}

function parseLocationFilterFromEnv(env: NodeJS.ProcessEnv): {
  explicitUfs: IngresseUf[];
  citySlugs: string[];
} {
  const tokens = [
    ...splitLocationFilterTokens(env.INGRESSE_UFS),
    ...splitLocationFilterTokens(env.INGRESSE_CITIES),
  ];

  const explicitUfs: IngresseUf[] = [];
  const citySlugs: string[] = [];

  for (const token of tokens) {
    const classified = classifyLocationToken(token);
    if (classified.kind === 'uf') {
      if (!explicitUfs.includes(classified.uf)) {
        explicitUfs.push(classified.uf);
      }
    } else if (classified.kind === 'city' && !citySlugs.includes(classified.slug)) {
      citySlugs.push(classified.slug);
    }
  }

  return { explicitUfs, citySlugs };
}

function inferUfForCitySlug(citySlug: string): IngresseUf | undefined {
  const slug = citySlug.trim().toLowerCase();
  if (!slug) return undefined;

  for (const uf of INGRESSE_ALL_BRAZIL_UFS) {
    const list = SHOTGUN_UF_CITY_SLUGS[uf];
    if (list?.includes(slug)) {
      return uf;
    }
  }

  const fromSlug = lookupTouristDistrictByCitySlug(slug);
  if (fromSlug?.municipalityUf && UF_SET.has(fromSlug.municipalityUf)) {
    return fromSlug.municipalityUf as IngresseUf;
  }

  const fromName = lookupTouristDistrictByPlaceName(slug.replace(/-/g, ' '));
  if (fromName?.municipalityUf && UF_SET.has(fromName.municipalityUf)) {
    return fromName.municipalityUf as IngresseUf;
  }

  return undefined;
}

function resolveCitySearch(
  citySlug: string
): { city: string; stateUf?: IngresseUf } {
  const normalized = normalizeCityToken(citySlug);
  const suffixed = normalized.match(/^(.+)-([a-z]{2})$/);
  if (suffixed) {
    const ufCandidate = suffixed[2]!.toUpperCase();
    if (UF_SET.has(ufCandidate)) {
      return {
        city: suffixed[1]!,
        stateUf: ufCandidate as IngresseUf,
      };
    }
  }

  const stateUf = inferUfForCitySlug(normalized);
  return stateUf ? { city: normalized, stateUf } : { city: normalized };
}

export function resolveIngresseCollectUfs(env: NodeJS.ProcessEnv = process.env): IngresseUf[] {
  const scopes = resolveIngresseCollectScopes(env);
  const ufs = [
    ...new Set(
      scopes
        .map((scope) => scope.stateUf)
        .filter((uf): uf is IngresseUf => Boolean(uf) && UF_SET.has(String(uf)))
    ),
  ];
  if (ufs.length > 0) {
    return ufs;
  }
  if (scopes.some((scope) => scope.city)) {
    return [];
  }
  return [...INGRESSE_ALL_BRAZIL_UFS];
}

/**
 * Escopos de busca na API pública `event-search.ingresse.com`.
 * - Sem cidades: uma busca por UF (`INGRESSE_UFS` / vars ou 27 UFs).
 * - Com cidades: aceita nomes/slugs no mesmo campo que UFs (`INGRESSE_UFS` ou workflow `ufs`).
 * - Só cidades: uma busca por cidade com UF inferida (ex. Salvador → BA); sem inferência, busca só por `city` na API.
 * - Cidades + UFs explícitas: produto cartesiano (ex. BA + salvador → salvador@BA).
 */
export function resolveIngresseCollectScopes(env: NodeJS.ProcessEnv = process.env): IngresseSearchScope[] {
  const { explicitUfs, citySlugs } = parseLocationFilterFromEnv(env);

  if (citySlugs.length === 0) {
    const ufs = explicitUfs.length > 0 ? explicitUfs : [...INGRESSE_ALL_BRAZIL_UFS];
    return ufs.map((uf) => ({
      label: uf,
      stateUf: uf,
    }));
  }

  const resolvedCities = citySlugs.map((slug) => ({
    slug,
    ...resolveCitySearch(slug),
  }));

  if (explicitUfs.length > 0) {
    const scopes: IngresseSearchScope[] = [];
    for (const uf of explicitUfs) {
      for (const { city } of resolvedCities) {
        scopes.push({
          label: `${city}@${uf}`,
          stateUf: uf,
          city,
        });
      }
    }
    return scopes;
  }

  return resolvedCities.map(({ city, stateUf }) => ({
    label: stateUf ? `${city}@${stateUf}` : city,
    stateUf,
    city,
  }));
}