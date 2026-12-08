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

export function isDateWithinSescWindow(when: Date, window: { from: Date; to: Date }): boolean {
  const t = when.getTime();
  return t >= window.from.getTime() && t <= window.to.getTime();
}