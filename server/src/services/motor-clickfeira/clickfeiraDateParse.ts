import { buildBrazilDate, parseDayMonthText } from '../motor-sesc/sescDateParse';
import { inferYearForMonthDay } from '../motor-arena-fontenova/arenaFontenovaDateParse';
import { eventYmdInBahia } from '../events/ingestCollectHorizon';
import { parseBilheteriaDigitalHmFromText } from '../motor-bilheteria-digital/bilheteriaDigitalDateParse';

const PT_LONG_DATE =
  /^(\d{1,2})\s+de\s+(janeiro|fevereiro|março|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)(?:\s+de\s+(\d{4}))?$/i;

const BR_SLASH_DATE = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/;

function parsePortugueseLongDate(
  raw: string,
  referenceDate = new Date()
): { year: number; month: number; day: number } | null {
  const normalized = raw.replace(/\s+/g, ' ').trim();
  const match = normalized.match(PT_LONG_DATE);
  if (!match) return null;

  const day = Number.parseInt(match[1]!, 10);
  const base = parseDayMonthText(`${day} ${match[2]}`, referenceDate.getFullYear());
  if (!base || Number.isNaN(base.getTime())) return null;
  const month = base.getMonth() + 1;
  const year = match[3]
    ? Number.parseInt(match[3], 10)
    : inferYearForMonthDay(month, day, referenceDate);
  return { year, month, day };
}

export function parseClickFeiraListingDateText(
  raw: string,
  referenceDate = new Date()
): { start: Date; timeTbd: boolean } | null {
  const parts = parsePortugueseLongDate(raw, referenceDate);
  if (!parts) return null;
  const start = buildBrazilDate(parts.year, parts.month, parts.day, null);
  if (Number.isNaN(start.getTime())) return null;
  return { start, timeTbd: true };
}

export function parseClickFeiraDetailDateText(
  raw: string,
  hourText?: string,
  referenceDate = new Date()
): { date: Date; timeTbd: boolean } | null {
  const normalized = raw.replace(/\s+/g, ' ').trim();
  const slash = normalized.match(BR_SLASH_DATE);
  if (slash) {
    const day = Number.parseInt(slash[1]!, 10);
    const month = Number.parseInt(slash[2]!, 10);
    const year = Number.parseInt(slash[3]!, 10);
    const hm = hourText ? parseBilheteriaDigitalHmFromText(hourText) : null;
    const date = buildBrazilDate(year, month, day, hm);
    if (Number.isNaN(date.getTime())) return null;
    return { date, timeTbd: !hm };
  }

  const longParts = parsePortugueseLongDate(normalized, referenceDate);
  if (!longParts) return null;
  const hm = hourText ? parseBilheteriaDigitalHmFromText(hourText) : null;
  const date = buildBrazilDate(longParts.year, longParts.month, longParts.day, hm);
  if (Number.isNaN(date.getTime())) return null;
  return { date, timeTbd: !hm };
}

export function clickFeiraEventYmd(when: Date): string {
  return eventYmdInBahia(when);
}