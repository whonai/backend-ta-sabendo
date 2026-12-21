import { describe, expect, it } from '@jest/globals';
import {
  ARENA_FONTENOVA_CRON_SCHEDULE_STALE_MS,
  evaluateArenaFontenovaCronScheduleStatus,
} from '../src/services/motor-arena-fontenova/arenaFontenovaScraperRunReport';

describe('evaluateArenaFontenovaCronScheduleStatus', () => {
  const now = Date.parse('2026-12-05T15:00:00.000Z');

  it('marca stale sem cron Arena Fonte Nova registrado', () => {
    const status = evaluateArenaFontenovaCronScheduleStatus(null, now);
    expect(status.stale).toBe(true);
    expect(status.alertMessage).toContain('Arena Fonte Nova');
  });

  it('ok quando último cron está dentro da janela', () => {
    const recent = new Date(now - ARENA_FONTENOVA_CRON_SCHEDULE_STALE_MS + 60_000).toISOString();
    const status = evaluateArenaFontenovaCronScheduleStatus(recent, now);
    expect(status.stale).toBe(false);
    expect(status.alertMessage).toBeUndefined();
  });

  it('marca stale após a janela sem cron', () => {
    const old = new Date(now - ARENA_FONTENOVA_CRON_SCHEDULE_STALE_MS - 1).toISOString();
    const status = evaluateArenaFontenovaCronScheduleStatus(old, now);
    expect(status.stale).toBe(true);
    expect(status.alertMessage).toContain('seg/qua/sáb');
  });
});
