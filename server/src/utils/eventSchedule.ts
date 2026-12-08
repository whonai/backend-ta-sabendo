import { AppEvent } from '../types';

const TZ = 'America/Bahia';
const REF_CATALOG_YMD = '2026-09-04';
const YMD_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isValidYmd(ymd: unknown): ymd is string {
  return typeof ymd === 'string' && YMD_RE.test(ymd);
}

export function formatYmdInBahia(date: Date = new Date()): string {
  if (Number.isNaN(date.getTime())) {
    return formatYmdInBahia(new Date());
  }
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const y = parts.find(p => p.type === 'year')?.value ?? '1970';
  const m = parts.find(p => p.type === 'month')?.value ?? '01';
  const d = parts.find(p => p.type === 'day')?.value ?? '01';
  return `${y}-${m}-${d}`;
}

export function dayDiffYmd(fromYmd: string, toYmd: string): number {
  const a = new Date(`${fromYmd}T12:00:00-03:00`).getTime();
  const b = new Date(`${toYmd}T12:00:00-03:00`).getTime();
  return Math.round((b - a) / 86400000);
}

/** Soma dias em calendário (YYYY-MM-DD), sem drift de fuso. */
/** Segunda e domingo (YYYY-MM-DD) da semana calendário atual em America/Bahia. */
export function getCalendarWeekBoundsYmd(referenceDate = new Date()): {
  startYmd: string;
  endYmd: string;
} {
  const todayYmd = formatYmdInBahia(referenceDate);
  const anchor = new Date(`${todayYmd}T12:00:00-03:00`);
  const dayOfWeek = anchor.getDay();
  const mondayOffset = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  const monday = new Date(anchor);
  monday.setDate(monday.getDate() + mondayOffset);
  const sunday = new Date(monday);
  sunday.setDate(sunday.getDate() + 6);
  return {
    startYmd: formatYmdInBahia(monday),
    endYmd: formatYmdInBahia(sunday),
  };
}

export type PublicEventsWhenFilter = 'today' | 'tomorrow' | 'this_week' | 'weekend';

export function parsePublicEventsWhen(raw: unknown): PublicEventsWhenFilter | null {
  const v = String(raw ?? '').trim().toLowerCase();
  if (v === 'today' || v === 'tomorrow' || v === 'this_week' || v === 'weekend') {
    return v;
  }
  return null;
}

/** Intervalos fechados para `GET /api/events?when=` — alinhados aos chips da listagem. */
export function resolvePublicEventsWhenYmdRange(
  when: PublicEventsWhenFilter,
  now = new Date()
): { startYmd: string; endYmd: string } {
  const todayYmd = formatYmdInBahia(now);
  if (when === 'today') {
    return { startYmd: todayYmd, endYmd: todayYmd };
  }
  if (when === 'tomorrow') {
    const tomorrowYmd = addDaysToYmd(todayYmd, 1);
    return { startYmd: tomorrowYmd, endYmd: tomorrowYmd };
  }
  const { startYmd: mondayYmd, endYmd: sundayYmd } = getCalendarWeekBoundsYmd(now);
  if (when === 'this_week') {
    return { startYmd: todayYmd, endYmd: sundayYmd };
  }
  return { startYmd: addDaysToYmd(mondayYmd, 4), endYmd: sundayYmd };
}

export function addDaysToYmd(ymd: string, days: number): string {
  if (!isValidYmd(ymd)) {
    throw new Error(`Data inválida: ${ymd}`);
  }
  const [y, m, d] = ymd.split('-').map(Number);
  const utc = Date.UTC(y, m - 1, d + days);
  const nd = new Date(utc);
  const yy = nd.getUTCFullYear();
  const mm = String(nd.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(nd.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function shiftCatalogDate(anchorYmd: string, now = new Date()): string {
  if (!isValidYmd(anchorYmd)) {
    return formatYmdInBahia(now);
  }
  const nowYmd = formatYmdInBahia(now);
  const shift = dayDiffYmd(REF_CATALOG_YMD, nowYmd);
  return addDaysToYmd(anchorYmd, shift);
}

export function dayLabelForEvent(eventYmd: string, now = new Date()): string {
  if (!isValidYmd(eventYmd)) {
    return 'Data a confirmar';
  }
  const nowYmd = formatYmdInBahia(now);
  const diff = dayDiffYmd(nowYmd, eventYmd);
  if (diff === 0) return 'Hoje';
  if (diff === 1) return 'Amanhã';
  if (diff === -1) return 'Ontem';
  const label = new Date(`${eventYmd}T12:00:00-03:00`).toLocaleDateString('pt-BR', {
    timeZone: TZ,
    weekday: 'long',
  });
  if (label === 'Invalid Date') return 'Data a confirmar';
  return label.charAt(0).toUpperCase() + label.slice(1);
}

/** Extrai date (YYYY-MM-DD) e HH:mm em horário de Feira a partir de ISO UTC. */
export function parseIsoToBahiaSchedule(iso?: string): { date: string; startTime: string } {
  if (!iso) {
    return { date: formatYmdInBahia(), startTime: '20:00' };
  }
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) {
    return { date: formatYmdInBahia(), startTime: '20:00' };
  }
  const date = d.toLocaleDateString('en-CA', { timeZone: TZ });
  const startTime = d.toLocaleTimeString('en-GB', {
    timeZone: TZ,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  return { date, startTime };
}

export function normalizeHm(value: unknown, fallback = '20:00'): string {
  if (typeof value !== 'string' || !/^\d{1,2}:\d{2}$/.test(value.trim())) {
    return fallback;
  }
  const [h, m] = value.split(':').map(Number);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/** Garante campos de agenda exigidos pelo front (ficha / Agora / Eventos). */
export function ensureEventScheduleFields(
  event: Pick<AppEvent, 'date' | 'dayLabel' | 'startTime' | 'endTime'>,
  now = new Date()
): Pick<AppEvent, 'date' | 'dayLabel' | 'startTime' | 'endTime'> {
  let date = isValidYmd(event.date) ? event.date : formatYmdInBahia(now);
  const startTime = normalizeHm(event.startTime);
  const endTime = event.endTime ? normalizeHm(event.endTime) : undefined;

  let dayLabel = event.dayLabel;
  if (!dayLabel || dayLabel === 'Invalid Date' || dayLabel.toLowerCase().includes('invalid')) {
    dayLabel = dayLabelForEvent(date, now);
  }

  return { date, dayLabel, startTime, endTime };
}

function parseTimeHm(hm: string): { h: number; m: number } {
  const [h, m] = hm.split(':').map(Number);
  return { h: h || 0, m: m || 0 };
}

/** Início/fim do evento em ms (horário de Feira, UTC-3). */
export function eventWindowMs(event: Pick<AppEvent, 'date' | 'startTime' | 'endTime'>): {
  startMs: number;
  endMs: number;
} {
  const date = isValidYmd(event.date) ? event.date : formatYmdInBahia();
  const { h: sh, m: sm } = parseTimeHm(event.startTime || '20:00');
  const startMs = new Date(
    `${date}T${String(sh).padStart(2, '0')}:${String(sm).padStart(2, '0')}:00-03:00`
  ).getTime();

  let endMs: number;
  if (event.endTime) {
    const { h: eh, m: em } = parseTimeHm(event.endTime);
    endMs = new Date(
      `${date}T${String(eh).padStart(2, '0')}:${String(em).padStart(2, '0')}:00-03:00`
    ).getTime();
    if (endMs <= startMs) endMs += 86400000;
  } else {
    endMs = startMs + 4 * 3600000;
  }
  return { startMs, endMs };
}

export function isEventLiveNow(event: AppEvent, now = new Date()): boolean {
  if (event.status === 'closed') return false;
  const { startMs, endMs } = eventWindowMs(event);
  const t = now.getTime();
  return t >= startMs && t <= endMs;
}

export function isEventUpcoming(event: AppEvent, now = new Date(), withinDays = 14): boolean {
  if (event.status === 'closed') return false;
  const { startMs } = eventWindowMs(event);
  const t = now.getTime();
  if (startMs >= t) return startMs - t <= withinDays * 86400000;
  return isEventLiveNow(event, now);
}

export function isEventPast(event: AppEvent, now = new Date()): boolean {
  const { endMs } = eventWindowMs(event);
  return now.getTime() > endMs;
}

export function isEventRelevantForPulse(event: AppEvent, now = new Date()): boolean {
  if (event.status === 'closed') return false;
  if (isEventPast(event, now)) return false;
  return isEventUpcoming(event, now, 14);
}

/** Janela pós-início para confirmação ao vivo (“tá rolando?”) — 3h em America/Bahia. */
export const LIVE_CONFIRMATION_WINDOW_MS = 3 * 60 * 60 * 1000;

export function eventStartMs(event: Pick<AppEvent, 'date' | 'startTime' | 'endTime'>): number {
  return eventWindowMs(event).startMs;
}

export function liveConfirmationWindowEndMs(
  event: Pick<AppEvent, 'date' | 'startTime' | 'endTime'>
): number {
  return eventStartMs(event) + LIVE_CONFIRMATION_WINDOW_MS;
}

export function isInLiveConfirmationWindow(event: AppEvent, now = new Date()): boolean {
  if (event.status === 'closed') return false;
  const start = eventStartMs(event);
  const end = start + LIVE_CONFIRMATION_WINDOW_MS;
  const t = now.getTime();
  return t >= start && t < end;
}

export function isPastLiveConfirmationWindow(event: AppEvent, now = new Date()): boolean {
  const t = now.getTime();
  const start = eventStartMs(event);
  if (t < start) return false;
  return t >= liveConfirmationWindowEndMs(event);
}
