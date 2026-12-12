/** Contexto curto para logs CloudWatch / Admin (título · data · local). */
export type FlyerPersistLogAction =
  | 'AUTO_PUBLICADO'
  | 'PENDENTE'
  | 'ATUALIZADO'
  | 'MERGED'
  | 'DUPLICADO'
  | 'PULADO_DUPLICADO'
  | 'DESCARTADO'
  | 'ERRO'
  | 'RESUMO';

export type FlyerPersistItemLog = {
  action: FlyerPersistLogAction;
  eventId?: string;
  title?: string;
  date?: string;
  locationLabel?: string;
  sourceFrame?: string;
  confidence?: 'high' | 'medium' | 'low';
  reason?: string;
};

export function flyerEventLocationLabel(fields: {
  venueName?: unknown;
  city?: unknown;
  neighborhood?: unknown;
}): string {
  const venue = String(fields.venueName ?? '').trim();
  const city = String(fields.city ?? '').trim();
  const hood = String(fields.neighborhood ?? '').trim();
  if (venue && city) return `${venue}, ${city}`;
  if (venue && hood) return `${venue} (${hood})`;
  return venue || city || hood || 'local não informado';
}

export function flyerEventLogContext(fields: {
  title?: unknown;
  date?: unknown;
  startTime?: unknown;
  venueName?: unknown;
  city?: unknown;
  neighborhood?: unknown;
}): string {
  const title = String(fields.title ?? '—').trim().slice(0, 100) || '—';
  const when = [fields.date, fields.startTime]
    .map((v) => String(v ?? '').trim())
    .filter(Boolean)
    .join(' ');
  const where = flyerEventLocationLabel(fields);
  return `"${title}" · ${when || 'data?'} · ${where}`;
}

export function logFlyerPersistLine(
  logPrefix: string,
  action: FlyerPersistLogAction,
  detail: string
): void {
  // eslint-disable-next-line no-console
  console.log(`${logPrefix} ${action}: ${detail}`);
}

export function appendFlyerPersistItemLog(
  logs: FlyerPersistItemLog[],
  entry: FlyerPersistItemLog
): void {
  logs.push(entry);
}