import { addDaysToYmd, formatYmdInBahia } from '../../utils/eventSchedule';

/** Alinhado ao front (`PUBLIC_EVENTS_TAB_HORIZON_DAYS`). */
export const PUBLIC_EVENTS_TAB_HORIZON_DAYS = 45;

export const PUBLIC_EVENTS_LIST_DEFAULT_LIMIT = 120;
export const PUBLIC_EVENTS_LIST_MAX_LIMIT = 200;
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

/** Reduz scan no Mongo — só programação recente/futura quando não há filtro de dia explícito. */
export function applyPublicEventsDateHorizon(
  filter: Record<string, unknown>,
  query: Record<string, string | undefined>
): void {
  if (query.date) return;
  const today = formatYmdInBahia();
  const minDate = addDaysToYmd(today, -1);
  const maxDate = addDaysToYmd(today, PUBLIC_EVENTS_TAB_HORIZON_DAYS);
  filter.date = { $gte: minDate, $lte: maxDate };
}