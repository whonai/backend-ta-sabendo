import { formatYmdInBahia } from '../utils/eventSchedule';

export type EngagementPeriod = 'upcoming' | 'all' | 'past';

export function parseEngagementPeriod(raw: string | undefined): EngagementPeriod {
  if (raw === 'past' || raw === 'all') return raw;
  return 'upcoming';
}

function escapeRegexLiteral(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Filtro da listagem admin de engajamento.
 *
 * - Só eventos com pelo menos um `goingCount` ou `interestedCount` (> 0).
 * - `upcoming`: `date` (YYYY-MM-DD) ≥ hoje em America/Bahia.
 * - `past`: `date` string < hoje (eventos sem data válida não entram).
 * - `all`: sem corte por data.
 */
export function buildEngagementListFilter(
  period: EngagementPeriod,
  searchQuery: string
): Record<string, unknown> {
  const todayYmd = formatYmdInBahia();
  const clauses: Record<string, unknown>[] = [
    { $or: [{ goingCount: { $gt: 0 } }, { interestedCount: { $gt: 0 } }] },
  ];

  if (period === 'upcoming') {
    clauses.push({ date: { $gte: todayYmd } });
  } else if (period === 'past') {
    clauses.push({ date: { $lt: todayYmd, $type: 'string' } });
  }

  const trimmed = searchQuery.trim();
  if (trimmed) {
    const re = new RegExp(escapeRegexLiteral(trimmed), 'i');
    clauses.push({
      $or: [{ title: re }, { venueName: re }, { address: re }, { neighborhood: re }],
    });
  }

  return { $and: clauses };
}