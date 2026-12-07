import type { NormalizedSymplaEvent } from './types.js';
import { classifyEventCategory } from './eventAppCategory.js';
import { normalizeSymplaMatchText } from './symplaTextNormalize.js';

/** Rótulos Sympla que indicam evento virtual (quarentena). */
export const SYMPLA_BLOCKED_CATEGORY_LABELS = [
  'online',
  'evento virtual',
] as const;

/** @deprecated Mantido para compat — curadoria bloqueia só online. */
export const SYMPLA_ALLOWED_CATEGORY_LABELS = [
  'festas e shows',
  'arte, cultura e lazer',
  'teatros e espetaculos',
  'stand up comedy',
  'gastronomia',
  'infantil',
  'passeios e tours',
  'esportes',
  'religiao e espiritualidade',
  'congressos e palestras',
  'cursos e workshops',
] as const;

/** @deprecated Blacklist de título desativada — use classificação em categorias. */
export const SYMPLA_TITLE_KEYWORD_BLACKLIST = [] as const;

/** @deprecated Blacklist de categoria desativada exceto online. */
export const SYMPLA_CATEGORY_BLACKLIST_FRAGMENTS = ['online'] as const;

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
  return /\bonline\b|evento\s*virtual|virtual\b/.test(key);
}

/** @deprecated Preferir `!isSymplaBlockedCategory` — demais categorias passam. */
export function isSymplaAllowedCategory(symplaCategory: string | null | undefined): boolean {
  return !isSymplaBlockedCategory(symplaCategory);
}

/** @deprecated Sem blacklist de título — sempre false. */
export function symplaTitleMatchesKeywordBlacklist(_title: string): boolean {
  return false;
}

/** Motivo auditável para quarentena Mongo (`filterReason`). Apenas eventos online. */
export function symplaBlacklistFilterReason(event: NormalizedSymplaEvent): string | null {
  if (event.is_online) return 'blacklist:online';

  const key = symplaCategoryKey(event.sympla_category);
  if (key && /\bonline\b|evento\s*virtual|virtual\b/.test(key)) return 'blacklist:online';

  return null;
}

export function rejectSymplaEventForAppCuration(
  event: NormalizedSymplaEvent
): SymplaCurationRejectReason | null {
  const reason = symplaBlacklistFilterReason(event);
  if (!reason) return null;
  return 'online_event';
}

/** Reaplica `app_category` via classificador (Sympla + texto). */
export function withAppCategoryFromSympla(event: NormalizedSymplaEvent): NormalizedSymplaEvent {
  const app_category = classifyEventCategory({
    title: event.title,
    symplaCategory: event.sympla_category,
    sourceCategory: event.app_category,
  });
  return { ...event, app_category };
}