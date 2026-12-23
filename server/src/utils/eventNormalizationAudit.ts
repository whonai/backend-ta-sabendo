export type EventNormalizationCorrection = {
  field: string;
  action: 'fixed' | 'discarded';
  detail?: string;
};

export const EVENT_NORMALIZE_LOG_PREFIX = '[event:normalize]';

export function logEventNormalizationCorrections(
  doc: Record<string, unknown>,
  corrections: EventNormalizationCorrection[]
): void {
  if (corrections.length === 0) return;
  const id = String(doc.id || doc.externalId || '').trim() || '-';
  const source = String(doc.source || 'unknown').trim() || 'unknown';
  const parts = corrections.map(
    (c) => `${c.field}:${c.action}${c.detail ? `(${c.detail})` : ''}`
  );
  console.info(`${EVENT_NORMALIZE_LOG_PREFIX} id=${id} source=${source} ${parts.join(' ')}`);
}