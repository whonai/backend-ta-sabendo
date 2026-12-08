import { isValidYmd, parseIsoToBahiaSchedule } from '../../utils/eventSchedule';
import type { ApiNinjasSoccerMatch } from './apiNinjasSoccerClient';

/** 12:00 em America/Bahia (UTC-3) → 15:00Z — evita cair no dia anterior na listagem. */
const BAHIA_NOON_UTC_SUFFIX = 'T15:00:00.000Z';

const UTC_PLACEHOLDER_START_RE = /T(00:00:00|11:00:00)(\.000)?Z$/i;

export type ApiNinjasKickoffResolution = {
  startIso: string;
  startMs: number;
  timeTbd: boolean;
};

function bahiaNoonUtcIso(ymd: string): string {
  return `${ymd}${BAHIA_NOON_UTC_SUFFIX}`;
}

function isBlankStartTime(raw: string | null | undefined): boolean {
  return raw == null || !String(raw).trim();
}

function isUtcPlaceholderStartTime(iso: string): boolean {
  return UTC_PLACEHOLDER_START_RE.test(iso.trim());
}

function localHourInBahiaFromIso(iso: string): number {
  const { startTime } = parseIsoToBahiaSchedule(iso);
  const hour = Number.parseInt(startTime.split(':')[0] ?? '', 10);
  return Number.isFinite(hour) ? hour : 20;
}

function resolveMatchYmd(match: Pick<ApiNinjasSoccerMatch, 'date'>): string {
  const fromDate = match.date?.slice(0, 10) ?? '';
  if (isValidYmd(fromDate)) return fromDate;
  return parseIsoToBahiaSchedule(new Date().toISOString()).date;
}

/** Cenários A/B/C da API Ninjas (`start_time` ausente ou placeholder da CBF). */
export function resolveApiNinjasMatchKickoff(
  match: Pick<ApiNinjasSoccerMatch, 'date' | 'start_time'>
): ApiNinjasKickoffResolution {
  const matchYmd = resolveMatchYmd(match);

  if (isBlankStartTime(match.start_time)) {
    const startIso = bahiaNoonUtcIso(matchYmd);
    return { startIso, startMs: Date.parse(startIso), timeTbd: true };
  }

  const startRaw = String(match.start_time).trim();

  if (isUtcPlaceholderStartTime(startRaw) || localHourInBahiaFromIso(startRaw) < 10) {
    const startIso = bahiaNoonUtcIso(matchYmd);
    return { startIso, startMs: Date.parse(startIso), timeTbd: true };
  }

  const startMs = Date.parse(startRaw);
  return {
    startIso: startRaw,
    startMs: Number.isFinite(startMs) ? startMs : 0,
    timeTbd: false,
  };
}

/** Horário local em Bahia entre 00:00 e 09:59 (placeholders já persistidos). */
export function isBahiaEarlyMorningClock(clock: string): boolean {
  const trimmed = clock.trim();
  if (!/^\d{1,2}:\d{2}$/.test(trimmed)) return false;
  const hour = Number.parseInt(trimmed.split(':')[0] ?? '', 10);
  return Number.isFinite(hour) && hour < 10;
}