const PUBLIC_EVENT_STATUS_EXCLUDED = [
  'pending',
  'rejected',
  'pending_location',
  'filtered_out',
] as const;

/** Eventos visíveis no app público (mapa, pulse, listagens). */
export const PUBLIC_EVENT_STATUS_FILTER = {
  status: {
    $nin: [...PUBLIC_EVENT_STATUS_EXCLUDED],
  },
};

/** Índices parciais alinhados ao `GET /api/events`. */
export const PUBLIC_EVENTS_PARTIAL_FILTER = {
  status: { $nin: [...PUBLIC_EVENT_STATUS_EXCLUDED] },
} as const;

export function isPublicEventStatus(status: string | undefined): boolean {
  return (
    status !== 'pending' &&
    status !== 'rejected' &&
    status !== 'pending_location' &&
    status !== 'filtered_out'
  );
}
