import { describe, expect, it } from '@jest/globals';
import {
  TICKETMAKER_CRON_SCHEDULE_STALE_MS,
  evaluateTicketmakerCronScheduleStatus,
} from '../src/services/motor-ticketmaker/ticketmakerScraperRunReport';

describe('evaluateTicketmakerCronScheduleStatus', () => {
  const now = Date.parse('2026-12-05T15:00:00.000Z');

  it('marca stale sem cron TicketMaker registrado', () => {
    const status = evaluateTicketmakerCronScheduleStatus(null, now);
    expect(status.stale).toBe(true);
    expect(status.alertMessage).toContain('TicketMaker');
  });

  it('ok quando último cron TicketMaker está dentro da janela', () => {
    const recent = new Date(now - TICKETMAKER_CRON_SCHEDULE_STALE_MS + 60_000).toISOString();
    const status = evaluateTicketmakerCronScheduleStatus(recent, now);
    expect(status.stale).toBe(false);
    expect(status.alertMessage).toBeUndefined();
  });

  it('marca stale após a janela sem cron', () => {
    const old = new Date(now - TICKETMAKER_CRON_SCHEDULE_STALE_MS - 1).toISOString();
    const status = evaluateTicketmakerCronScheduleStatus(old, now);
    expect(status.stale).toBe(true);
    expect(status.alertMessage).toBeDefined();
  });
});
