import {
  buildBrazilDate,
  parseDayMonthText,
  parseHmFromText,
} from '../motor-sesc/sescDateParse';
import { inferYearForMonthDay } from '../motor-arena-fontenova/arenaFontenovaDateParse';

const PT_DAY_LONG_MONTH =
  /(\d{1,2})\s+de\s+(janeiro|fevereiro|março|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)/gi;

export function parseBilheteriaDigitalHmFromText(raw: string): { hour: number; minute: number } | null {
  const text = raw.replace(/\s+/g, ' ').trim();
  const atMatch = text.match(/(?:às|as)\s*(\d{1,2})(?::(\d{2}))?/i);
  if (atMatch) {
    return {
      hour: Number.parseInt(atMatch[1]!, 10),
      minute: atMatch[2] ? Number.parseInt(atMatch[2], 10) : 0,
    };
  }
  const hOnly = text.match(/\b(\d{1,2})h(?:\s*(\d{2}))?\b/i);
  if (hOnly) {
    return {
      hour: Number.parseInt(hOnly[1]!, 10),
      minute: hOnly[2] ? Number.parseInt(hOnly[2], 10) : 0,
    };
  }
  return parseHmFromText(text);
}

function parseSinglePortugueseDateToken(
  token: string,
  referenceDate: Date
): { year: number; month: number; day: number } | null {
  const cleaned = token.replace(/\s+/g, ' ').trim();
  const match = cleaned.match(/(\d{1,2})\s+de\s+([A-Za-zÀ-ú]+)/i);
  if (!match) {
    const short = parseDayMonthText(cleaned, referenceDate.getFullYear());
    if (!short || Number.isNaN(short.getTime())) return null;
    const month = short.getMonth() + 1;
    const day = short.getDate();
    const year = inferYearForMonthDay(month, day, referenceDate);
    return { year, month, day };
  }
  const day = Number.parseInt(match[1]!, 10);
  const base = parseDayMonthText(`${day} ${match[2]}`, referenceDate.getFullYear());
  if (!base || Number.isNaN(base.getTime())) return null;
  const month = base.getMonth() + 1;
  const year = inferYearForMonthDay(month, day, referenceDate);
  return { year, month, day };
}

/** Vitrine: `25 de Dezembro` ou `25 de Dezembro a 04 de Janeiro` (start + optional end). */
export function parseBilheteriaDigitalListingDateText(
  raw: string,
  referenceDate = new Date()
): { start: Date; end?: Date; timeTbd: boolean } | null {
  const normalized = raw.replace(/\s+/g, ' ').trim();
  if (!normalized) return null;

  const rangeParts = normalized.split(/\s+a\s+/i).map((p) => p.trim()).filter(Boolean);
  const startParts = parseSinglePortugueseDateToken(rangeParts[0] ?? normalized, referenceDate);
  if (!startParts) return null;

  const start = buildBrazilDate(startParts.year, startParts.month, startParts.day, null);
  if (Number.isNaN(start.getTime())) return null;

  let end: Date | undefined;
  if (rangeParts.length > 1) {
    const endParts = parseSinglePortugueseDateToken(rangeParts[1]!, referenceDate);
    if (endParts) {
      let endYear = endParts.year;
      const startKey = startParts.month * 100 + startParts.day;
      const endKey = endParts.month * 100 + endParts.day;
      if (endKey < startKey) {
        endYear = startParts.year + 1;
      }
      const builtEnd = buildBrazilDate(endYear, endParts.month, endParts.day, null);
      if (!Number.isNaN(builtEnd.getTime())) end = builtEnd;
    }
  }

  return { start, end, timeTbd: true };
}

/** Detalhe: bloco topo + texto longo (`Horário: 15h`). */
export function parseBilheteriaDigitalDetailSchedule(
  parts: {
    listingDateText?: string;
    topoDayHour?: string;
    descriptionText?: string;
    topoDay?: number;
    topoMonthToken?: string;
  },
  referenceDate = new Date()
): { date: Date; endDate?: Date; timeTbd: boolean } | null {
  let year: number | undefined;
  let month: number | undefined;
  let day: number | undefined;

  if (parts.topoDay && parts.topoMonthToken) {
    const base = parseDayMonthText(`${parts.topoDay} ${parts.topoMonthToken}`, referenceDate.getFullYear());
    if (base && !Number.isNaN(base.getTime())) {
      month = base.getMonth() + 1;
      day = base.getDate();
      year = inferYearForMonthDay(month, day, referenceDate);
    }
  }

  if (!year || !month || !day) {
    const fromListing = parts.listingDateText
      ? parseBilheteriaDigitalListingDateText(parts.listingDateText, referenceDate)
      : null;
    if (!fromListing) return null;
    year = fromListing.start.getFullYear();
    month = fromListing.start.getMonth() + 1;
    day = fromListing.start.getDate();
    const hmFromDesc = parseBilheteriaDigitalHmFromText(
      `${parts.topoDayHour ?? ''} ${parts.descriptionText ?? ''}`
    );
    const when = buildBrazilDate(year, month, day, hmFromDesc);
    if (Number.isNaN(when.getTime())) return null;
    return {
      date: when,
      endDate: fromListing.end,
      timeTbd: !hmFromDesc,
    };
  }

  const hm =
    parseBilheteriaDigitalHmFromText(`${parts.topoDayHour ?? ''} ${parts.descriptionText ?? ''}`) ??
    null;
  const when = buildBrazilDate(year, month, day, hm);
  if (Number.isNaN(when.getTime())) return null;

  const fromListing = parts.listingDateText
    ? parseBilheteriaDigitalListingDateText(parts.listingDateText, referenceDate)
    : null;

  return {
    date: when,
    endDate: fromListing?.end,
    timeTbd: !hm,
  };
}

/** Extrai datas longas no texto de informações (fallback). */
export function extractBilheteriaDigitalDatesFromLongText(text: string): string[] {
  const matches: string[] = [];
  let m: RegExpExecArray | null;
  const re = new RegExp(PT_DAY_LONG_MONTH.source, 'gi');
  while ((m = re.exec(text)) !== null) {
    matches.push(m[0]!);
  }
  return matches;
}