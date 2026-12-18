import { formatYmdInBahia } from '../../utils/eventSchedule';

const PT_MONTH: Record<string, number> = {
  jan: 1,
  fev: 2,
  mar: 3,
  abr: 4,
  mai: 5,
  jun: 6,
  jul: 7,
  ago: 8,
  set: 9,
  out: 10,
  nov: 11,
  dez: 12,
};

function inferYear(month: number, reference: Date): number {
  const refYmd = formatYmdInBahia(reference);
  const refYear = Number(refYmd.slice(0, 4));
  const refMonth = Number(refYmd.slice(5, 7));
  if (month < refMonth - 1) return refYear + 1;
  return refYear;
}

export function parseTicketmakerListingScheduleLine(
  line: string,
  reference = new Date()
): { date: Date; timeTbd: boolean } | null {
  const compact = line.replace(/\s+/g, ' ').trim();
  if (!compact) return null;

  const monthMatch = compact.match(/\b(\d{1,2})\s*(jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)\b/i);
  if (!monthMatch) return null;
  const day = Number(monthMatch[1]);
  const month = PT_MONTH[monthMatch[2]!.toLowerCase()] ?? 0;
  if (!day || !month) return null;
  const year = inferYear(month, reference);
  const ymd = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const iso = `${ymd}T20:00:00-03:00`;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return { date, timeTbd: true };
}

/** Ex.: `19/12/2026 21:00` */
export function parseTicketmakerDetailDateTime(text: string): { date: Date; timeTbd: boolean } | null {
  const match = text.replace(/\s+/g, ' ').trim().match(/(\d{2})\/(\d{2})\/(\d{4})(?:\s+(\d{2}):(\d{2}))?/);
  if (!match) return null;
  const day = match[1]!;
  const month = match[2]!;
  const year = match[3]!;
  const hour = match[4];
  const minute = match[5];
  if (hour && minute) {
    const iso = `${year}-${month}-${day}T${hour}:${minute}:00-03:00`;
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return null;
    return { date, timeTbd: false };
  }
  const iso = `${year}-${month}-${day}T20:00:00-03:00`;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return { date, timeTbd: true };
}