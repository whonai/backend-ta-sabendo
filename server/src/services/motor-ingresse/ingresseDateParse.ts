import { eventYmdInBahia } from '../events/ingestCollectHorizon';

export type IngresseSessionRow = {
  dateTime?: string;
  id?: number;
  status?: string;
};

/** Horário não informado de forma confiável (meia-noite Bahia). */
export function ingresseSessionTimeLikelyTbd(when: Date): boolean {
  if (Number.isNaN(when.getTime())) return true;
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Bahia',
    hour: 'numeric',
    minute: 'numeric',
    hour12: false,
  }).formatToParts(when);
  const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? NaN);
  const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? NaN);
  return hour === 0 && minute === 0;
}

export function parseIngresseSessionDateTime(raw: string | undefined): Date | null {
  const token = raw?.trim();
  if (!token) return null;
  const when = new Date(token);
  if (Number.isNaN(when.getTime())) return null;
  return when;
}

/**
 * Sessões cuja data (America/Bahia) cai na janela de ingestão.
 * Retorna a mais cedo como início e a mais tarde como fim.
 */
export function pickIngresseScheduleFromSessions(
  sessions: IngresseSessionRow[] | undefined,
  window: { fromYmd: string; toYmd: string }
): { start: Date; end?: Date; timeTbd: boolean } | null {
  if (!Array.isArray(sessions) || sessions.length === 0) return null;

  const inWindow: Date[] = [];
  for (const row of sessions) {
    const when = parseIngresseSessionDateTime(row.dateTime);
    if (!when) continue;
    const ymd = eventYmdInBahia(when);
    if (!ymd || ymd < window.fromYmd || ymd > window.toYmd) continue;
    inWindow.push(when);
  }

  if (inWindow.length === 0) return null;

  inWindow.sort((a, b) => a.getTime() - b.getTime());
  const start = inWindow[0]!;
  const end = inWindow.length > 1 ? inWindow[inWindow.length - 1] : undefined;
  const timeTbd = ingresseSessionTimeLikelyTbd(start);

  return { start, end, timeTbd };
}