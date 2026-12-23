import {
  buildBrazilDate,
  parseBrazilianSlashDate,
  parseDayMonthText,
  parseHmFromText,
} from '../motor-sesc/sescDateParse';
import { inferYearForMonthDay } from '../motor-arena-fontenova/arenaFontenovaDateParse';

const PIDA_COMPACT_DATE = /^(\d{1,2})\s*([A-Za-zÀ-ú]{3,})$/;

/** Token da listagem: `25Dez`, `05Jan`. */
export function parsePidaCompactDateToken(
  raw: string,
  referenceDate = new Date()
): { date: Date; timeTbd: boolean } | null {
  const token = raw.replace(/\s+/g, '').trim();
  const match = token.match(PIDA_COMPACT_DATE);
  if (!match) return null;

  const day = Number.parseInt(match[1]!, 10);
  const base = parseDayMonthText(`${day} ${match[2]}`, referenceDate.getFullYear());
  if (!base || Number.isNaN(base.getTime())) return null;

  const month = base.getMonth() + 1;
  const year = inferYearForMonthDay(month, day, referenceDate);
  const when = buildBrazilDate(year, month, day, null);
  if (Number.isNaN(when.getTime())) return null;
  return { date: when, timeTbd: true };
}

/** Detalhe: `25/12/2026` com horário opcional no texto ao redor. */
export function parsePidaDetailDateText(
  raw: string,
  descriptionForTime = ''
): { date: Date; timeTbd: boolean } | null {
  const line = raw.replace(/\s+/g, ' ').trim();
  const slashMatch = line.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (slashMatch) {
    const parsed = parseBrazilianSlashDate(slashMatch[0]);
    if (!parsed || Number.isNaN(parsed.getTime())) return null;
    const hm = parseHmFromText(`${line} ${descriptionForTime}`);
    const year = parsed.getFullYear();
    const month = parsed.getMonth() + 1;
    const day = parsed.getDate();
    const when = buildBrazilDate(year, month, day, hm);
    if (Number.isNaN(when.getTime())) return null;
    return { date: when, timeTbd: !hm };
  }

  return parsePidaCompactDateToken(line);
}