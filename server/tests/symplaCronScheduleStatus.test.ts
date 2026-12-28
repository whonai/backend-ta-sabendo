import { describe, expect, it } from '@jest/globals';
import {
  SYMPLA_CRON_SCHEDULE_STALE_ALERT,
  SYMPLA_CRON_SCHEDULE_STALE_MS,
  evaluateSymplaCronScheduleStatus,
} from '../src/services/motor/symplaScraperRunReport';

describe('evaluateSymplaCronScheduleStatus', () => {
  const now = Date.parse('2026-12-05T15:00:00.000Z');

  it('marca stale sem nenhum cron registrado', () => {
    const status = evaluateSymplaCronScheduleStatus(null, now);
    expect(status.stale).toBe(true);
    expect(status.alertMessage).toBe(SYMPLA_CRON_SCHEDULE_STALE_ALERT);
  });

  it('ok quando último cron está dentro da janela', () => {
    const recent = new Date(now - SYMPLA_CRON_SCHEDULE_STALE_MS + 60_000).toISOString();
    const status = evaluateSymplaCronScheduleStatus(recent, now);
    expect(status.stale).toBe(false);
    expect(status.alertMessage).toBeUndefined();
  });

  it('marca stale após 72h sem cron', () => {
    const old = new Date(now - SYMPLA_CRON_SCHEDULE_STALE_MS - 1).toISOString();
    const status = evaluateSymplaCronScheduleStatus(old, now);
    expect(status.stale).toBe(true);
    expect(status.alertMessage).toBeDefined();
  });
});