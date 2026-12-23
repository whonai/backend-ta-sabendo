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

/**
 * Blacklist conservadora de título — só nichos médicos/corporativos fechados.
 * Na dúvida, o evento não bate aqui e segue para o app.
 */
export const SYMPLA_TITLE_KEYWORD_BLACKLIST: readonly RegExp[] = [
  /congresso\s+m[eé]dic/,
  /simp[oó]sio\s+m[eé]dic/,
  /jornada\s+m[eé]dic/,
  /assembleia\s+geral/,
  /treinamento\s+corporativ/,
  /capacita[cç][aã]o\s+t[eé]cnic/,
  /\bwebinar\b/,
];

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

export function symplaTitleMatchesKeywordBlacklist(title: string): boolean {
  const t = normalizeSymplaMatchText(title);
  if (!t) return false;
  return SYMPLA_TITLE_KEYWORD_BLACKLIST.some((re) => re.test(t));
}

function symplaTitleBlacklistFilterReason(title: string): string | null {
  if (!symplaTitleMatchesKeywordBlacklist(title)) return null;
  return 'blacklist:corporate_medical';
}

/** Motivo auditável para quarentena Mongo (`filterReason`). Online + blacklist enxuta de título. */
export function symplaBlacklistFilterReason(event: NormalizedSymplaEvent): string | null {
  if (event.is_online) return 'blacklist:online';

  const key = symplaCategoryKey(event.sympla_category);
  if (key && /\bonline\b|evento\s*virtual|virtual\b/.test(key)) return 'blacklist:online';

  const titleReason = symplaTitleBlacklistFilterReason(event.title);
  if (titleReason) return titleReason;

  return null;
}

export function rejectSymplaEventForAppCuration(
  event: NormalizedSymplaEvent
): SymplaCurationRejectReason | null {
  const reason = symplaBlacklistFilterReason(event);
  if (!reason) return null;
  if (reason === 'blacklist:online') return 'online_event';
  return 'title_blacklist';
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