/** Status exibidos na fila admin GET /admin/events/pending (sem alterar clear-all). */
export const ADMIN_EVENT_REVIEW_QUEUE_STATUSES = ['pending', 'pending_location'] as const;

export type AdminEventReviewQueueStatus = (typeof ADMIN_EVENT_REVIEW_QUEUE_STATUSES)[number];

export function buildAdminReviewQueueFilter(options?: { source?: string }): Record<string, unknown> {
  const filter: Record<string, unknown> = {
    status: { $in: [...ADMIN_EVENT_REVIEW_QUEUE_STATUSES] },
  };
  const source = options?.source?.trim();
  if (source) {
    filter.source = source;
  }
  return filter;
}