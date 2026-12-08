import { normalizeAppEventCategory } from './eventAppCategory';

export const VIBE_TAG_FREE_ENTRY = '0800';

/** Ordem oficial dos selos — usada na UI e no filtro `vibeTag`. */
export const OFFICIAL_VIBE_TAGS = [
  VIBE_TAG_FREE_ENTRY,
  'Pós-trampo',
  'Pós-aula',
  'De boa',
  'Esquenta',
  'Pra virar a noite',
  'Domingueira',
] as const;

export type OfficialVibeTag = (typeof OFFICIAL_VIBE_TAGS)[number];

const OFFICIAL_SET = new Set<string>(OFFICIAL_VIBE_TAGS);

const FREE_PRICE_RE =
  /^(gr[aá]tis|gratuito|entrada\s*franca|franca|0800|free|0)(\s|$)|^r\$\s*0([,.]0+)?\s*$/i;

export function eventIsFree(event: Record<string, unknown>): boolean {
  if (event.isFree === true || event.is_free === true) return true;
  const price = String(event.price ?? '').trim();
  if (!price) return true;
  return FREE_PRICE_RE.test(price);
}

function parseHmToMinutes(hm: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hm.trim());
  if (!m) return null;
  const hours = Number(m[1]);
  const mins = Number(m[2]);
  if (!Number.isFinite(hours) || !Number.isFinite(mins)) return null;
  if (hours < 0 || hours > 23 || mins < 0 || mins > 59) return null;
  return hours * 60 + mins;
}

function weekdayFromYmdBahia(ymd: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return null;
  const anchor = new Date(`${ymd}T12:00:00-03:00`);
  if (Number.isNaN(anchor.getTime())) return null;
  return anchor.getDay();
}

function isMinutesInInclusiveRange(minutes: number, startHm: string, endHm: string): boolean {
  const start = parseHmToMinutes(startHm);
  const end = parseHmToMinutes(endHm);
  if (start == null || end == null) return false;
  return minutes >= start && minutes <= end;
}

export function classifyEventVibeTags(event: Record<string, unknown>): OfficialVibeTag[] {
  const tags = new Set<OfficialVibeTag>();

  if (eventIsFree(event)) {
    tags.add(VIBE_TAG_FREE_ENTRY);
  }

  const ymd = String(event.date ?? '').trim();
  const startMinutes = parseHmToMinutes(String(event.startTime ?? ''));
  if (!ymd || startMinutes == null) {
    return OFFICIAL_VIBE_TAGS.filter((t) => tags.has(t));
  }

  const dow = weekdayFromYmdBahia(ymd);
  if (dow == null) {
    return OFFICIAL_VIBE_TAGS.filter((t) => tags.has(t));
  }

  const category = normalizeAppEventCategory(String(event.category || 'shows'));
  const isBarOrShow = category === 'barzinho' || category === 'shows';
  const isCalmCategory = category === 'cultura' || category === 'palestras';

  const isWeekday = dow >= 1 && dow <= 5;
  const isFriday = dow === 5;
  const isSaturday = dow === 6;
  const isSunday = dow === 0;

  if (isWeekday && isBarOrShow && isMinutesInInclusiveRange(startMinutes, '17:30', '20:30')) {
    tags.add('Pós-trampo');
  }

  if (isWeekday && isMinutesInInclusiveRange(startMinutes, '18:00', '22:00')) {
    tags.add('Pós-aula');
  }

  if (isCalmCategory) {
    tags.add('De boa');
  }

  if (
    (isFriday || isSaturday) &&
    isBarOrShow &&
    isMinutesInInclusiveRange(startMinutes, '19:00', '22:30')
  ) {
    tags.add('Esquenta');
  }

  const lateNightStart = parseHmToMinutes('23:00');
  if (lateNightStart != null && startMinutes >= lateNightStart && isBarOrShow) {
    tags.add('Pra virar a noite');
  }

  if (isSunday && isMinutesInInclusiveRange(startMinutes, '12:00', '20:00')) {
    tags.add('Domingueira');
  }

  return OFFICIAL_VIBE_TAGS.filter((t) => tags.has(t));
}

export function sanitizeManualVibeTags(raw: unknown): OfficialVibeTag[] {
  if (!Array.isArray(raw)) return [];
  const out: OfficialVibeTag[] = [];
  for (const item of raw) {
    const s = String(item).trim();
    if (OFFICIAL_SET.has(s) && !out.includes(s as OfficialVibeTag)) {
      out.push(s as OfficialVibeTag);
    }
  }
  return out;
}

/** Classificação automática na escrita — respeita `vibeTagsLocked`. */
export function applyVibeTagsOnWrite(doc: Record<string, unknown>): void {
  if (doc.vibeTagsLocked === true) return;
  doc.vibeTags = classifyEventVibeTags(doc);
}