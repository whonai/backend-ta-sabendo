import { buildBrazilDate, parseDayMonthText, parseHmFromText } from '../motor-sesc/sescDateParse';
import { inferYearForMonthDay } from '../motor-arena-fontenova/arenaFontenovaDateParse';

export function parseShotgunIsoDateTime(value: string | undefined): Date | null {
  const raw = value?.trim();
  if (!raw) return null;
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed;
}

function normalizeShotgunMonthToken(token: string): string {
  return token.replace(/\./g, '').trim();
}

function parseShotgunHm(timeToken: string): { hour: number; minute: number } | null {
  const match = timeToken.match(/(\d{1,2}):(\d{2})/);
  if (match) {
    return {
      hour: Number.parseInt(match[1]!, 10),
      minute: Number.parseInt(match[2]!, 10),
    };
  }
  return parseHmFromText(timeToken);
}

export type ShotgunParsedDisplaySchedule = {
  start: Date;
  end?: Date;
  /** Texto original ou ISO sintético para `shotgunTimeLikelyTbd`. */
  startLabel: string;
  endLabel?: string;
};

const WEEKDAY_PREFIX =
  /^\s*(?:segunda|terça|terca|quarta|quinta|sexta|sábado|sabado|domingo)(?:-feira)?\s+/i;

/**
 * Formatos exibidos na Shotgun, ex.:
 * - `terça 29 dez de 19:00 a 03:00`
 * - `29 de dez. | 19:00`
 * - `quarta 6 jan 2027 de 23:00 a 04:00`
 * - `6 de jan. de 2027 | 23:00`
 */
export function parseShotgunDisplayDateText(
  raw: string,
  referenceDate = new Date()
): ShotgunParsedDisplaySchedule | null {
  const original = raw.replace(/\s+/g, ' ').trim();
  if (!original) return null;

  let work = original.replace(WEEKDAY_PREFIX, '').trim();
  let endHm: { hour: number; minute: number } | null = null;
  const endRange = work.match(/\s+a\s+(\d{1,2}:\d{2})\s*$/i);
  if (endRange) {
    endHm = parseShotgunHm(endRange[1]!);
    work = work.slice(0, endRange.index).trim();
  }

  let startHm: { hour: number; minute: number } | null = null;
  const pipeTime = work.match(/\|\s*(\d{1,2}:\d{2})\s*$/i);
  if (pipeTime) {
    startHm = parseShotgunHm(pipeTime[1]!);
    work = work.slice(0, pipeTime.index).trim();
  }
  if (!startHm) {
    const deTime = work.match(/\s+de\s+(\d{1,2}:\d{2})\s*$/i);
    if (deTime) {
      startHm = parseShotgunHm(deTime[1]!);
      work = work.slice(0, deTime.index).trim();
    }
  }

  let day: number | undefined;
  let month: number | undefined;
  let year: number | undefined;

  const withYear =
    work.match(/(\d{1,2})\s+de\s+([a-zà-ú.]+)\.?\s+de\s+(\d{4})/i) ??
    work.match(/(\d{1,2})\s+([a-zà-ú.]+)\.?\s+(\d{4})/i);
  if (withYear) {
    day = Number.parseInt(withYear[1]!, 10);
    const monthBase = parseDayMonthText(
      `${day} ${normalizeShotgunMonthToken(withYear[2]!)}`,
      referenceDate.getFullYear()
    );
    if (!monthBase || Number.isNaN(monthBase.getTime())) return null;
    month = monthBase.getMonth() + 1;
    year = Number.parseInt(withYear[3]!, 10);
  } else {
    const noYear = work.match(/(\d{1,2})\s+de\s+([a-zà-ú.]+)\.?/i) ?? work.match(/(\d{1,2})\s+([a-zà-ú.]+)\.?/i);
    if (!noYear) return null;
    day = Number.parseInt(noYear[1]!, 10);
    const monthBase = parseDayMonthText(
      `${day} ${normalizeShotgunMonthToken(noYear[2]!)}`,
      referenceDate.getFullYear()
    );
    if (!monthBase || Number.isNaN(monthBase.getTime())) return null;
    month = monthBase.getMonth() + 1;
    year = inferYearForMonthDay(month, day, referenceDate);
  }

  if (day == null || month == null || year == null) return null;

  const start = buildBrazilDate(year, month, day, startHm);
  if (Number.isNaN(start.getTime())) return null;

  let end: Date | undefined;
  if (endHm) {
    let endYear = year;
    let endMonth = month;
    let endDay = day;
    const startMinutes = startHm ? startHm.hour * 60 + startHm.minute : 12 * 60;
    const endMinutes = endHm.hour * 60 + endHm.minute;
    if (endMinutes <= startMinutes) {
      const next = buildBrazilDate(year, month, day, startHm ?? { hour: 12, minute: 0 });
      if (!Number.isNaN(next.getTime())) {
        const bump = new Date(next.getTime() + 86_400_000);
        endYear = bump.getFullYear();
        endMonth = bump.getMonth() + 1;
        endDay = bump.getDate();
      }
    }
    const endBuilt = buildBrazilDate(endYear, endMonth, endDay, endHm);
    if (!Number.isNaN(endBuilt.getTime())) end = endBuilt;
  }

  const startLabel = startHm ? original : `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return {
    start,
    end,
    startLabel,
    endLabel: end ? original : undefined,
  };
}

/** ISO (`startDate` / `startTime`) e, em seguida, texto exibido na UI. */
export function parseShotgunDateTime(
  value: string | undefined,
  referenceDate = new Date()
): { date: Date; endDate?: Date; label: string; endLabel?: string } | null {
  const iso = parseShotgunIsoDateTime(value);
  if (iso) {
    return { date: iso, label: value?.trim() ?? iso.toISOString() };
  }
  const display = value ? parseShotgunDisplayDateText(value, referenceDate) : null;
  if (!display) return null;
  return {
    date: display.start,
    endDate: display.end,
    label: display.startLabel,
    endLabel: display.endLabel,
  };
}

/** Horário ausente ou meia-noite UTC com apenas data → timeTbd. */
export function shotgunTimeLikelyTbd(iso: string | undefined, parsed: Date): boolean {
  const raw = iso?.trim() ?? '';
  if (!raw) return true;
  if (/T00:00:00(?:\.000)?Z$/i.test(raw)) return true;
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return true;
  if (parsed.getUTCHours() === 0 && parsed.getUTCMinutes() === 0 && !raw.includes(':')) return true;
  if (!/\d{1,2}:\d{2}/.test(raw) && !raw.includes('T')) return true;
  return false;
}