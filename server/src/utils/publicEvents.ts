/** Eventos visíveis no app público (mapa, pulse, listagens). */
export const PUBLIC_EVENT_STATUS_FILTER = {
  status: {
    $nin: ['pending', 'rejected', 'pending_location', 'filtered_out'] as string[],
  },
};

export function isPublicEventStatus(status: string | undefined): boolean {
  return (
    status !== 'pending' &&
    status !== 'rejected' &&
    status !== 'pending_location' &&
    status !== 'filtered_out'
  );
}
