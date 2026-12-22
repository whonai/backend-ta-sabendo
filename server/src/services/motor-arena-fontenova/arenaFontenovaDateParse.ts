import {
  buildBrazilDate,
  parseDayMonthText,
  parseHmFromText,
} from '../motor-sesc/sescDateParse';
import { eventYmdInBahia } from '../events/ingestCollectHorizon';

const PT_MONTH_LONG =
  /(\d{1,2})\s+de\s+(janeiro|fevereiro|março|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)\s+de\s+(\d{4})/i;

/**
 * Escolhe ano civil para "18 dez" com base no calendário America/Bahia:
 * se o dia/mês já passou neste ano, assume o próximo.
 */
export function inferYearForMonthDay(month: number, day: number, now = new Date()): number {
  const currentYmd = eventYmdInBahia(now);
  const year = now.getFullYear();
  const candidateYmd = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  if (candidateYmd >= currentYmd) return year;
  return year + 1;
}

/** Linha da listagem: `18 dez  |  sex  -  17h00` ou `18 dez | sex | 17h00`. */
export function parseArenaListingScheduleLine(
  raw: string,
  referenceDate = new Date()
): { date: Date; timeTbd: boolean } | null {
  const line = raw.replace(/\s+/g, ' ').trim();
  if (!line) return null;

  const monthMatch = line.match(/(\d{1,2})\s+([A-Za-zÀ-ú]{3,})/);
  if (!monthMatch) return null;
  const day = Number.parseInt(monthMatch[1]!, 10);
  const base = parseDayMonthText(`${day} ${monthMatch[2]}`, referenceDate.getFullYear());
  if (!base || Number.isNaN(base.getTime())) return null;

  const month = base.getMonth() + 1;
  const year = inferYearForMonthDay(month, day, referenceDate);
  const hm = parseHmFromText(line);
  const when = buildBrazilDate(year, month, day, hm);
  if (Number.isNaN(when.getTime())) return null;
  return { date: when, timeTbd: !hm };
}

/** Bloco de detalhe: `Data: 18 de dezembro de 2026 (sexta-feira)`. */
export function parseArenaDetailScheduleFromHtmlText(
  text: string
): { date: Date; timeTbd: boolean } | null {
  const normalized = text.replace(/\s+/g, ' ').trim();
  const dataMatch = normalized.match(PT_MONTH_LONG);
  if (dataMatch) {
    const day = Number.parseInt(dataMatch[1]!, 10);
    const fromToken = parseDayMonthText(`${day} ${dataMatch[2]}`, Number.parseInt(dataMatch[3]!, 10));
    if (!fromToken) return null;
    const month = fromToken.getMonth() + 1;
    const year = Number.parseInt(dataMatch[3]!, 10);
    const horarioMatch = normalized.match(
      /hor[aá]rio(?:\s+de\s+abertura(?:\s+da\s+casa)?)?:\s*(\d{1,2})h(?:\s*(\d{2}))?/i
    );
    const hm = horarioMatch
      ? {
          hour: Number.parseInt(horarioMatch[1]!, 10),
          minute: horarioMatch[2] ? Number.parseInt(horarioMatch[2], 10) : 0,
        }
      : parseHmFromText(normalized);
    const when = buildBrazilDate(year, month, day, hm);
    if (Number.isNaN(when.getTime())) return null;
    return { date: when, timeTbd: !hm };
  }

  return parseArenaListingScheduleLine(normalized);
}