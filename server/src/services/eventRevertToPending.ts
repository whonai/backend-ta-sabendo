/** Status de moderação que podem voltar para fila de revisão. */
export const REVERT_TO_PENDING_FROM_STATUSES = new Set(['rejected', 'published']);

export function canRevertEventToPending(status: string | undefined): boolean {
  return REVERT_TO_PENDING_FROM_STATUSES.has(String(status || ''));
}