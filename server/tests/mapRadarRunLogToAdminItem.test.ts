import { evaluateClickFeiraCronScheduleStatus } from '../src/services/motor-clickfeira/clickfeiraScraperRunReport';
import { SHOTGUN_CRON_SCHEDULE_PAUSED } from '../src/services/motor-shotgun/shotgunScraperRunReport';
import { mergeAdminScraperRunItems } from '../src/services/scraperRuns/mergeAdminScraperRunItems';
import {
  INSTAGRAM_RADAR_RUN_LOG_SOURCE,
  mapRadarRunLogToAdminItem,
} from '../src/services/scraperRuns/mapRadarRunLogToAdminItem';

test('mapRadarRunLogToAdminItem preenche modo, resumo e parcial', () => {
  const row = mapRadarRunLogToAdminItem({
    id: 'log-1',
    executedAt: '2025-12-01T12:00:00.000Z',
    durationMs: 60_000,
    totalCollected: 5,
    alreadyInDb: 3,
    pendingCreated: 0,
    trigger: 'cron',
    handleCount: 2,
  });
  expect(row.source).toBe(INSTAGRAM_RADAR_RUN_LOG_SOURCE);
  expect(row.mode).toBe('automatic');
  expect(row.summary.expected).toBe(8);
  expect(row.summary.collected).toBe(0);
  expect(row.summary.skipped).toBe(3);
  expect(row.outcomeStatus).toBe('partial');
});

test('mergeAdminScraperRunItems ordena por finishedAt', () => {
  const merged = mergeAdminScraperRunItems(
    [
      {
        id: 's1',
        source: 'sympla',
        trigger: 'cron',
        startedAt: '2025-12-01T10:00:00.000Z',
        finishedAt: '2025-12-01T10:05:00.000Z',
        totals: {},
      },
    ],
    [
      {
        id: 'r1',
        executedAt: '2025-12-02T10:00:00.000Z',
        durationMs: 1000,
        totalCollected: 1,
        alreadyInDb: 0,
        pendingCreated: 1,
        trigger: 'manual',
      },
    ],
    10
  );
  expect(merged).toHaveLength(2);
  expect(merged[0]?.source).toBe(INSTAGRAM_RADAR_RUN_LOG_SOURCE);
  expect(merged[1]?.source).toBe('sympla');
});

test('Click Feira cron stale após janela', () => {
  const recent = evaluateClickFeiraCronScheduleStatus('2025-01-01T09:00:00.000Z', Date.parse('2025-01-02T10:00:00.000Z'));
  expect(recent.stale).toBe(false);
  const old = evaluateClickFeiraCronScheduleStatus('2025-01-01T09:00:00.000Z', Date.parse('2025-01-10T10:00:00.000Z'));
  expect(old.stale).toBe(true);
});

test('Shotgun agenda pausada não fica stale', () => {
  expect(SHOTGUN_CRON_SCHEDULE_PAUSED.paused).toBe(true);
  expect(SHOTGUN_CRON_SCHEDULE_PAUSED.stale).toBe(false);
});