const PUBLIC_EVENT_STATUS_EXCLUDED = [
  'pending',
  'rejected',
  'pending_location',
  'filtered_out',
  'closed',
] as const;

/** Allowlist para índice parcial no Mongo (`$nin` não é suportado no partialFilterExpression). */
export const PUBLIC_EVENT_STATUS_INCLUDED = [
  'published',
  'unconfirmed',
  'confirmed',
  'high_confidence',
  'disputed',
  'active',
  'live',
] as const;

/** Eventos visíveis no app público (mapa, pulse, listagens). */
export const PUBLIC_EVENT_STATUS_FILTER = {
  status: {
    $nin: [...PUBLIC_EVENT_STATUS_EXCLUDED],
  },
};

/** Índices parciais — subset indexado do filtro público (`$in` only). */
export const PUBLIC_EVENTS_PARTIAL_FILTER = {
  status: { $in: [...PUBLIC_EVENT_STATUS_INCLUDED] },
} as const;

export function isPublicEventStatus(status: string | undefined): boolean {
  return (
    status !== 'pending' &&
    status !== 'rejected' &&
    status !== 'pending_location' &&
    status !== 'filtered_out' &&
    status !== 'closed'
  );
}
