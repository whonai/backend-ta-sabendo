import { describe, expect, it } from '@jest/globals';
import {
  FOOTBALL_CRON_SCHEDULE_STALE_MS,
  evaluateFootballCronScheduleStatus,
} from '../src/services/motor-football/footballScraperRunReport';

describe('evaluateFootballCronScheduleStatus', () => {
  const now = Date.parse('2026-12-05T15:00:00.000Z');

  it('marca stale sem cron de jogos registrado', () => {
    const status = evaluateFootballCronScheduleStatus(null, now);
    expect(status.stale).toBe(true);
    expect(status.alertMessage).toContain('coleta de jogos');
  });

  it('ok quando último cron de futebol está dentro da janela', () => {
    const recent = new Date(now - FOOTBALL_CRON_SCHEDULE_STALE_MS + 60_000).toISOString();
    const status = evaluateFootballCronScheduleStatus(recent, now);
    expect(status.stale).toBe(false);
    expect(status.alertMessage).toBeUndefined();
  });
});