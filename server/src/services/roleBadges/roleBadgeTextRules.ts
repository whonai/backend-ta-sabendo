const EVENT_FREE_PRICE_RE =
  /^(gr[aá]tis|gratuito|gratuita|entrada\s+franca|free|0+([,.]0+)?\s*(reais|r\$)?)$/i;

const OPEN_BAR_MENTION_RE = /open\s*[-]?\s*bar|openbar|consuma[cç][aã]o\s+livre/i;

export function normalizeNeighborhoodLabel(value: string | undefined | null): string {
  return String(value ?? '')
    .trim()
    .toLocaleLowerCase('pt-BR')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/\s+/g, ' ');
}

export function isEventFreeForRoleBadge(price: string | undefined | null): boolean {
  const trimmed = String(price ?? '').trim();
  if (!trimmed) return true;
  if (EVENT_FREE_PRICE_RE.test(trimmed)) return true;
  if (/^r\$\s*0([,.]0+)?$/i.test(trimmed)) return true;
  const lower = trimmed.toLocaleLowerCase('pt-BR');
  if (lower.includes('grátis') || lower.includes('gratis') || lower.includes('gratuito')) {
    return true;
  }
  return false;
}

export function textMentionsOpenBar(...parts: Array<string | undefined | null>): boolean {
  const merged = parts
    .map((part) => String(part ?? '').trim())
    .filter(Boolean)
    .join(' ');
  if (!merged) return false;
  return OPEN_BAR_MENTION_RE.test(merged);
}

/** Horário com início até 08:59 (caçador do 08:00). */
export function isEarlyMorningEventStart(startTime: string | undefined | null): boolean {
  const raw = String(startTime ?? '').trim();
  if (!raw) return false;
  const match = raw.match(/^(\d{1,2})(?::(\d{2}))?/);
  if (!match) return false;
  const hour = Number(match[1]);
  const minute = match[2] != null ? Number(match[2]) : 0;
  if (!Number.isFinite(hour) || !Number.isFinite(minute)) return false;
  if (hour < 8) return true;
  if (hour === 8 && minute <= 59) return true;
  return false;
}