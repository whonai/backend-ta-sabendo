import type { NormalizedSymplaEvent } from './types.js';

export type SymplaQuarantinedEvent = {
  event: NormalizedSymplaEvent;
  filterReason: string;
};

export type SymplaQuarantineMap = Map<string, SymplaQuarantinedEvent>;

export function rememberSymplaQuarantine(
  store: SymplaQuarantineMap,
  event: NormalizedSymplaEvent,
  filterReason: string
): void {
  const id = event.external_id?.trim();
  if (!id) return;
  store.set(id, { event, filterReason });
}

export function symplaQuarantineList(store: SymplaQuarantineMap): SymplaQuarantinedEvent[] {
  return [...store.values()];
}