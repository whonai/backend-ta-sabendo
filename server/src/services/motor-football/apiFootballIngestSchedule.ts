import { formatYmdInBahia, parseIsoToBahiaSchedule } from '../../utils/eventSchedule';

/** `date` + `startTime` alinham índices compostos da listagem pública (`citySlug` + `category` + `date`). */
export function attachPublicListScheduleFields(doc: Record<string, unknown>): void {
  const raw = doc.startDate;
  let when: Date | null = null;
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    when = raw;
  } else if (typeof raw === 'string' && raw.trim()) {
    const parsed = new Date(raw);
    if (!Number.isNaN(parsed.getTime())) when = parsed;
  }
  if (!when) return;
  const { startTime } = parseIsoToBahiaSchedule(when.toISOString());
  doc.date = formatYmdInBahia(when);
  doc.startTime = startTime;
}