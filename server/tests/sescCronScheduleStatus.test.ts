import { describe, expect, it } from '@jest/globals';
import {
  SESC_CRON_SCHEDULE_STALE_MS,
  evaluateSescCronScheduleStatus,
} from '../src/services/motor-sesc/sescScraperRunReport';

describe('evaluateSescCronScheduleStatus', () => {
  const now = Date.parse('2026-12-05T15:00:00.000Z');

  it('marca stale sem cron Sesc registrado', () => {
    const status = evaluateSescCronScheduleStatus(null, now);
    expect(status.stale).toBe(true);
    expect(status.alertMessage).toContain('Sesc');
  });

  it('ok quando último cron Sesc está dentro da janela', () => {
    const recent = new Date(now - SESC_CRON_SCHEDULE_STALE_MS + 60_000).toISOString();
    const status = evaluateSescCronScheduleStatus(recent, now);
    expect(status.stale).toBe(false);
    expect(status.alertMessage).toBeUndefined();
  });

  it('marca stale após a janela sem cron', () => {
    const old = new Date(now - SESC_CRON_SCHEDULE_STALE_MS - 1).toISOString();
    const status = evaluateSescCronScheduleStatus(old, now);
    expect(status.stale).toBe(true);
    expect(status.alertMessage).toBeDefined();
  });
});
