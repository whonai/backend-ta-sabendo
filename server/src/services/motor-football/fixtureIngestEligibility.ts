import type { ApiFootballFixtureResponseItem } from './apiFootballTypes';

const TERMINAL_FIXTURE_STATUSES = new Set([
  'FT',
  'AET',
  'PEN',
  'AWD',
  'WO',
  'CANC',
  'ABD',
  'PST',
]);

/** Não publica jogos encerrados/cancelados/adiados sem nova data. */
export function isApiFootballFixtureIngestEligible(
  item: ApiFootballFixtureResponseItem,
  nowMs: number = Date.now()
): boolean {
  const statusShort = String(item.fixture?.status?.short || '')
    .trim()
    .toUpperCase();
  if (statusShort && TERMINAL_FIXTURE_STATUSES.has(statusShort)) {
    return false;
  }

  const startMs = new Date(item.fixture?.date || '').getTime();
  if (!Number.isFinite(startMs)) return false;

  // Tolerância: partida ainda “ao vivo” até ~4h após kickoff (lista pública usa startDate).
  const liveGraceMs = 4 * 60 * 60 * 1000;
  return startMs + liveGraceMs >= nowMs;
}