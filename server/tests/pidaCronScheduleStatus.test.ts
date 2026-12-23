import { describe, expect, it } from '@jest/globals';
import {
  PIDA_CRON_SCHEDULE_STALE_MS,
  evaluatePidaCronScheduleStatus,
} from '../src/services/motor-pida/pidaScraperRunReport';

describe('evaluatePidaCronScheduleStatus', () => {
  const now = Date.parse('2026-12-05T15:00:00.000Z');

  it('marca stale sem cron Pida registrado', () => {
    const status = evaluatePidaCronScheduleStatus(null, now);
    expect(status.stale).toBe(true);
    expect(status.alertMessage).toContain('Pida');
  });

  it('ok quando último cron está dentro da janela', () => {
    const recent = new Date(now - PIDA_CRON_SCHEDULE_STALE_MS + 60_000).toISOString();
    const status = evaluatePidaCronScheduleStatus(recent, now);
    expect(status.stale).toBe(false);
    expect(status.alertMessage).toBeUndefined();
  });

  it('marca stale após a janela sem cron', () => {
    const old = new Date(now - PIDA_CRON_SCHEDULE_STALE_MS - 1).toISOString();
    const status = evaluatePidaCronScheduleStatus(old, now);
    expect(status.stale).toBe(true);
    expect(status.alertMessage).toContain('qua/sex');
  });
});