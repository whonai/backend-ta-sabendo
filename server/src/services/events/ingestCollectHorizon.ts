import { addDaysToYmd, formatYmdInBahia } from '../../utils/eventSchedule';
import { PUBLIC_EVENTS_TAB_HORIZON_DAYS } from './publicEventsListPagination';

export type IngestCollectWindow = {
  from: Date;
  to: Date;
  fromYmd: string;
  toYmd: string;
};

/** Horizonte de ingestão dos coletores: hoje (Bahia) → hoje + abas públicas (45d). */
export function ingestCollectWindow(): IngestCollectWindow {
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
 * Data do evento (calendário America/Bahia) >= hoje e até o horizonte de ingestão.
 * Comparação por YYYY-MM-DD evita falso “passado” em CI (UTC) vs usuário (BRT).
 */
export function isEventDateInIngestCollectRange(
  when: Date,
  window: { fromYmd: string; toYmd: string }
): boolean {
  const ymd = eventYmdInBahia(when);
  if (!ymd) return false;
  return ymd >= window.fromYmd && ymd <= window.toYmd;
}

/**
 * Horizonte de 45d com eventos em andamento: `endDate >= hoje` mesmo se `startDate` já passou.
 */
export function isEventScheduleInIngestCollectHorizon(
  start: Date,
  end: Date | undefined | null,
  window: { fromYmd: string; toYmd: string }
): boolean {
  const startYmd = eventYmdInBahia(start);
  if (!startYmd) return false;
  const endYmd =
    end && !Number.isNaN(end.getTime()) ? eventYmdInBahia(end) : startYmd;
  if (!endYmd) return false;
  if (endYmd < window.fromYmd) return false;
  if (startYmd > window.toYmd) return false;
  if (startYmd >= window.fromYmd && startYmd <= window.toYmd) return true;
  if (startYmd < window.fromYmd && endYmd >= window.fromYmd) return true;
  return false;
}