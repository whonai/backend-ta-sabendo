import {
  addDaysToYmd,
  formatYmdInBahia,
  parsePublicEventsWhen,
  resolvePublicEventsWhenYmdRange,
} from '../../utils/eventSchedule';

/** Alinhado ao front (`PUBLIC_EVENTS_TAB_HORIZON_DAYS`). */
export const PUBLIC_EVENTS_TAB_HORIZON_DAYS = 45;

export const PUBLIC_EVENTS_LIST_DEFAULT_LIMIT = 120;
export const PUBLIC_EVENTS_LIST_MAX_LIMIT = 150;
export const PUBLIC_EVENTS_LIST_MAX_PAGE = 40;

export type PublicEventsPagination = {
  page: number;
  limit: number;
  skip: number;
};

export function parsePublicEventsPagination(
  query: Record<string, string | undefined>
): PublicEventsPagination {
  const pageRaw = Number.parseInt(String(query.page ?? '1'), 10);
  const limitRaw = Number.parseInt(
    String(query.limit ?? PUBLIC_EVENTS_LIST_DEFAULT_LIMIT),
    10
  );
  const page = Number.isFinite(pageRaw) ? Math.min(PUBLIC_EVENTS_LIST_MAX_PAGE, Math.max(1, pageRaw)) : 1;
  const limit = Number.isFinite(limitRaw)
    ? Math.min(PUBLIC_EVENTS_LIST_MAX_LIMIT, Math.max(1, limitRaw))
    : PUBLIC_EVENTS_LIST_DEFAULT_LIMIT;
  return { page, limit, skip: (page - 1) * limit };
}

function appendMongoAnd(filter: Record<string, unknown>, clause: Record<string, unknown>): void {
  const prev = filter.$and;
  if (Array.isArray(prev)) {
    prev.push(clause);
    return;
  }
  filter.$and = [clause];
}

/**
 * Range fechado em `America/Bahia` (-03:00) até 23:59:59.999.
 * Mantém visíveis eventos cujo dia de início cai no intervalo (mesmo sem endDate)
 * e eventos em andamento com `endDate` >= início do dia de referência.
 */
function appendPublicEventsClosedDateRange(
  filter: Record<string, unknown>,
  startYmd: string,
  endYmd: string
): void {
  const rangeStart = new Date(`${startYmd}T00:00:00.000-03:00`);
  const rangeEnd = new Date(`${endYmd}T23:59:59.999-03:00`);
  appendMongoAnd(filter, {
    $or: [
      { date: { $gte: startYmd, $lte: endYmd } },
      { startDate: { $gte: rangeStart, $lte: rangeEnd } },
      {
        startDate: { $lte: rangeEnd },
        endDate: { $gte: rangeStart },
      },
    ],
  });
}

export function applyPublicEventsDateHorizon(
  filter: Record<string, unknown>,
  query: Record<string, string | undefined>
): void {
  const when = parsePublicEventsWhen(query.when);
  if (when) {
    const { startYmd, endYmd } = resolvePublicEventsWhenYmdRange(when);
    appendPublicEventsClosedDateRange(filter, startYmd, endYmd);
    return;
  }

  if (query.date) {
    const ymd = query.date.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return;
    delete filter.date;
    appendPublicEventsClosedDateRange(filter, ymd, ymd);
    return;
  }

  const today = formatYmdInBahia();
  const minDate = addDaysToYmd(today, -1);
  const maxDate = addDaysToYmd(today, PUBLIC_EVENTS_TAB_HORIZON_DAYS);
  const minStart = new Date(`${minDate}T00:00:00.000-03:00`);
  const maxStart = new Date(`${maxDate}T23:59:59.999-03:00`);
  const todayStart = new Date(`${today}T00:00:00.000-03:00`);

  appendMongoAnd(filter, {
    $or: [
      { date: { $gte: minDate, $lte: maxDate } },
      { startDate: { $gte: minStart, $lte: maxStart } },
      {
        startDate: { $lte: maxStart },
        endDate: { $gte: todayStart },
      },
    ],
  });
}
