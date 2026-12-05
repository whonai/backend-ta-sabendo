import type { NormalizedSymplaEvent } from './types.js';
import { mapSymplaCategoryToApp } from './symplaAppCategory.js';
import { normalizeSymplaMatchText } from './symplaTextNormalize.js';

/** Fragmentos na categoria Sympla que indicam conteúdo indesejado (blacklist, não whitelist). */
export const SYMPLA_CATEGORY_BLACKLIST_FRAGMENTS = [
  'relig',
  'espiritual',
  'congresso',
  'palestra',
  'curso',
  'workshop',
  'corporativo',
  'online',
] as const;

/** Rótulos Sympla legados ainda bloqueados quando batem exato. */
export const SYMPLA_BLOCKED_CATEGORY_LABELS = [
  'religiao e espiritualidade',
  'congressos e palestras',
  'cursos e workshops',
] as const;

export const SYMPLA_TITLE_KEYWORD_BLACKLIST = [
  'culto',
  'igreja',
  'retiro',
  'gospel',
  'missa',
  'congresso',
  'seminario',
  'workshop',
  'curso',
  'mentoria',
  'webinar',
  'assembleia',
  'treinamento',
] as const;

/** @deprecated Mantido para compat — curadoria usa blacklist, não whitelist. */
export const SYMPLA_ALLOWED_CATEGORY_LABELS = [
  'festas e shows',
  'arte, cultura e lazer',
  'teatros e espetaculos',
  'stand up comedy',
  'gastronomia',
  'infantil',
  'passeios e tours',
  'esportes',
] as const;

export type SymplaCurationRejectReason =
  | 'online_event'
  | 'title_blacklist'
  | 'blocked_sympla_category';

function symplaCategoryKey(symplaCategory: string | null | undefined): string {
  return normalizeSymplaMatchText(symplaCategory ?? '');
}

export function isSymplaBlockedCategory(symplaCategory: string | null | undefined): boolean {
  const key = symplaCategoryKey(symplaCategory);
  if (!key) return false;
  if (/\bonline\b|evento\s*virtual|virtual\b/.test(key)) return true;
  for (const fragment of SYMPLA_CATEGORY_BLACKLIST_FRAGMENTS) {
    if (key.includes(fragment)) return true;
  }
  return SYMPLA_BLOCKED_CATEGORY_LABELS.some(
    (blocked) => key === blocked || key.includes(blocked)
  );
}

/** @deprecated Preferir `!isSymplaBlockedCategory` — demais categorias passam. */
export function isSymplaAllowedCategory(symplaCategory: string | null | undefined): boolean {
  return !isSymplaBlockedCategory(symplaCategory);
}

export function symplaTitleMatchesKeywordBlacklist(title: string): boolean {
  const normalizedTitle = normalizeSymplaMatchText(title);
  if (!normalizedTitle) return false;
  for (const keyword of SYMPLA_TITLE_KEYWORD_BLACKLIST) {
    if (normalizedTitle.includes(keyword)) return true;
  }
  return false;
}

export function rejectSymplaEventForAppCuration(
  event: NormalizedSymplaEvent
): SymplaCurationRejectReason | null {
  if (event.is_online) return 'online_event';
  if (symplaTitleMatchesKeywordBlacklist(event.title)) return 'title_blacklist';
  if (isSymplaBlockedCategory(event.sympla_category)) return 'blocked_sympla_category';
  return null;
}

const DEFAULT_APP_CATEGORY = 'festas_shows' as const;

/** Reaplica `app_category` após curadoria; categoria Sympla desconhecida → festas/shows. */
export function withAppCategoryFromSympla(event: NormalizedSymplaEvent): NormalizedSymplaEvent {
  const app_category = mapSymplaCategoryToApp(event.sympla_category) ?? DEFAULT_APP_CATEGORY;
  return { ...event, app_category };
}