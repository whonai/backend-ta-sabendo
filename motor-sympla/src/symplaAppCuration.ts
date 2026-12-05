import type { NormalizedSymplaEvent } from './types.js';
import { mapSymplaCategoryToApp } from './symplaAppCategory.js';
import { normalizeSymplaMatchText } from './symplaTextNormalize.js';

/** Categorias Sympla aceitas na curadoria do app (rótulos oficiais). */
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

/** Categorias Sympla bloqueadas explicitamente. */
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

export type SymplaCurationRejectReason =
  | 'online_event'
  | 'title_blacklist'
  | 'blocked_sympla_category'
  | 'category_not_allowed'
  | 'missing_app_category';

function symplaCategoryKey(symplaCategory: string | null | undefined): string {
  return normalizeSymplaMatchText(symplaCategory ?? '');
}

export function isSymplaBlockedCategory(symplaCategory: string | null | undefined): boolean {
  const key = symplaCategoryKey(symplaCategory);
  if (!key) return false;
  if (/\bonline\b|evento\s*virtual|virtual\b/.test(key)) return true;
  return SYMPLA_BLOCKED_CATEGORY_LABELS.some(
    (blocked) => key === blocked || key.includes(blocked)
  );
}

export function isSymplaAllowedCategory(symplaCategory: string | null | undefined): boolean {
  const key = symplaCategoryKey(symplaCategory);
  if (!key) return false;
  return SYMPLA_ALLOWED_CATEGORY_LABELS.some(
    (allowed) => key === allowed || key.includes(allowed)
  );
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
  if (!isSymplaAllowedCategory(event.sympla_category)) return 'category_not_allowed';
  const appCategory = mapSymplaCategoryToApp(event.sympla_category);
  if (!appCategory) return 'missing_app_category';
  return null;
}

/** Reaplica `app_category` após curadoria (fonte: categoria Sympla). */
export function withAppCategoryFromSympla(event: NormalizedSymplaEvent): NormalizedSymplaEvent {
  const app_category = mapSymplaCategoryToApp(event.sympla_category);
  if (!app_category) return event;
  return { ...event, app_category };
}