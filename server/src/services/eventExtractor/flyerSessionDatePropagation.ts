import { dayDiffYmd, formatYmdInBahia, isValidYmd } from '../../utils/eventSchedule';
import type { GeminiFlyerExtractedFields } from './flyerIaExtractedFields';

/** Preenche data ausente em linhas da mesma sequência (reel/carrossel/agenda) a partir do último dia explícito. */
export function propagateFlyerSessionDates(
  rows: GeminiFlyerExtractedFields[]
): GeminiFlyerExtractedFields[] {
  if (rows.length <= 1) {
    return rows;
  }

  const todayYmd = formatYmdInBahia(new Date());
  let anchorYmd = '';
  return rows.map((row) => {
    const trimmed = row.date.trim();
    if (isValidYmd(trimmed)) {
      anchorYmd = trimmed;
      return {
        ...row,
        dateInPast: dayDiffYmd(todayYmd, trimmed) < 0,
      };
    }

    if (!anchorYmd) {
      return row;
    }

    return {
      ...row,
      date: anchorYmd,
      dateInferred: true,
      dateInPast: dayDiffYmd(todayYmd, anchorYmd) < 0,
    };
  });
}