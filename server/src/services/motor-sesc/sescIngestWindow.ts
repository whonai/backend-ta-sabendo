import { addDaysToYmd, formatYmdInBahia } from '../../utils/eventSchedule';
import { PUBLIC_EVENTS_TAB_HORIZON_DAYS } from '../events/publicEventsListPagination';

export function sescCollectWindow(): { from: Date; to: Date; fromYmd: string; toYmd: string } {
  const from = new Date();
  from.setHours(0, 0, 0, 0);
  const fromYmd = formatYmdInBahia(from);
  const toYmd = addDaysToYmd(fromYmd, PUBLIC_EVENTS_TAB_HORIZON_DAYS);
  const toParts = toYmd.split('-').map(Number);
  const to = new Date(toParts[0]!, toParts[1]! - 1, toParts[2]!, 23, 59, 59, 999);
  return { from, to, fromYmd, toYmd };
}

export function eventYmdInBahia(when: Date): string {
  if (Number.isNaN(when.getTime())) return '';
  return formatYmdInBahia(when);
}

/**
 * Ingestão Sesc: data do evento (calendário America/Bahia) >= hoje e até o horizonte do app.
 * Comparação por YYYY-MM-DD evita falso “passado” em CI (UTC) vs usuário (BRT).
 */
export function isSescEventInCollectRange(
  when: Date,
  window: { fromYmd: string; toYmd: string }
): boolean {
  const ymd = eventYmdInBahia(when);
  if (!ymd) return false;
  return ymd >= window.fromYmd && ymd <= window.toYmd;
}