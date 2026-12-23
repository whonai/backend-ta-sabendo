export function parseShotgunIsoDateTime(value: string | undefined): Date | null {
  const raw = value?.trim();
  if (!raw) return null;
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed;
}

/** Horário ausente ou meia-noite UTC com apenas data → timeTbd. */
export function shotgunTimeLikelyTbd(iso: string | undefined, parsed: Date): boolean {
  const raw = iso?.trim() ?? '';
  if (!raw) return true;
  if (/T00:00:00(?:\.000)?Z$/i.test(raw)) return true;
  if (parsed.getUTCHours() === 0 && parsed.getUTCMinutes() === 0 && !raw.includes(':')) return true;
  return false;
}