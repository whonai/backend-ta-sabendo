import {
  lookupTouristDistrictByCitySlug,
  lookupTouristDistrictByPlaceName,
} from '@ta-rolando/motor-sympla';
import { INGRESSE_ALL_BRAZIL_UFS } from '../motor-ingresse/ingresseConstants';
import { normalizeMeuBilheteCityToken } from './meuBilheteLocation';

const UF_SET = new Set<string>(INGRESSE_ALL_BRAZIL_UFS);

function splitFilterTokens(raw: string | undefined): string[] {
  const trimmed = raw?.trim();
  if (!trimmed) return [];
  return trimmed
    .split(/[,;\n]+/)
    .map((part) => part.trim())
    .filter(Boolean);
}

function classifyToken(token: string): { kind: 'uf'; uf: string } | { kind: 'city'; slug: string } {
  const upper = token.trim().toUpperCase();
  if (/^[A-Z]{2}$/.test(upper) && UF_SET.has(upper)) {
    return { kind: 'uf', uf: upper };
  }
  return { kind: 'city', slug: normalizeMeuBilheteCityToken(token) };
}

export type MeuBilheteCollectLocationFilter = {
  ufs: string[];
  citySlugs: string[];
};

export function resolveMeuBilheteCollectLocationFilter(
  env: NodeJS.ProcessEnv = process.env
): MeuBilheteCollectLocationFilter {
  const tokens = [
    ...splitFilterTokens(env.MEUBILHETE_STATES),
    ...splitFilterTokens(env.MEUBILHETE_UFS),
    ...splitFilterTokens(env.MEUBILHETE_CITIES),
  ];

  const ufs: string[] = [];
  const citySlugs: string[] = [];

  for (const token of tokens) {
    const classified = classifyToken(token);
    if (classified.kind === 'uf') {
      if (!ufs.includes(classified.uf)) ufs.push(classified.uf);
    } else if (!citySlugs.includes(classified.slug)) {
      citySlugs.push(classified.slug);
    }
  }

  if (citySlugs.length > 0 && ufs.length === 0) {
    for (const slug of citySlugs) {
      const fromSlug = lookupTouristDistrictByCitySlug(slug);
      const uf = fromSlug?.municipalityUf?.toUpperCase();
      if (uf && UF_SET.has(uf) && !ufs.includes(uf)) ufs.push(uf);
      const fromName = lookupTouristDistrictByPlaceName(slug.replace(/-/g, ' '));
      const uf2 = fromName?.municipalityUf?.toUpperCase();
      if (uf2 && UF_SET.has(uf2) && !ufs.includes(uf2)) ufs.push(uf2);
    }
  }

  return { ufs, citySlugs };
}