/** Status em que o admin não deve disparar push manual (fila, lixo ou encerrado). */
export const MANUAL_EVENT_PUSH_BLOCKED_STATUSES = new Set(['pending', 'rejected', 'closed']);