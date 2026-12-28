import { describe, expect, it } from '@jest/globals';
import {
  INSTAGRAM_RADAR_CRON_SCHEDULE_STALE_ALERT,
  INSTAGRAM_RADAR_CRON_SCHEDULE_STALE_MS,
  evaluateInstagramRadarCronScheduleStatus,
} from '../src/services/instagram/instagramRadarScraperRunReport';

describe('evaluateInstagramRadarCronScheduleStatus', () => {
  const now = Date.parse('2026-12-08T12:00:00.000Z');

  it('marca stale sem cron registrado', () => {
    const status = evaluateInstagramRadarCronScheduleStatus(null, now);
    expect(status.stale).toBe(true);
    expect(status.alertMessage).toBe(INSTAGRAM_RADAR_CRON_SCHEDULE_STALE_ALERT);
  });

  it('ok dentro da janela de 26h', () => {
    const recent = new Date(now - INSTAGRAM_RADAR_CRON_SCHEDULE_STALE_MS + 60_000).toISOString();
    const status = evaluateInstagramRadarCronScheduleStatus(recent, now);
    expect(status.stale).toBe(false);
    expect(status.alertMessage).toBeUndefined();
  });

  it('marca stale após 26h', () => {
    const old = new Date(now - INSTAGRAM_RADAR_CRON_SCHEDULE_STALE_MS - 1).toISOString();
    const status = evaluateInstagramRadarCronScheduleStatus(old, now);
    expect(status.stale).toBe(true);
    expect(status.alertMessage).toContain('Instagram Radar');
  });
});