import {
  buildScraperRunSummaryCounts,
  enrichScraperRunForApi,
  resolveScraperRunMode,
  resolveScraperRunOutcomeStatus,
} from '../src/services/scraperRuns/scraperRunAdminMeta';

test('resolveScraperRunMode: cron automático, manual/local manual', () => {
  expect(resolveScraperRunMode('cron')).toBe('automatic');
  expect(resolveScraperRunMode('manual')).toBe('manual');
  expect(resolveScraperRunMode('local')).toBe('manual');
});

test('sympla summary agrega ignorados e falhas de cidade', () => {
  const summary = buildScraperRunSummaryCounts({
    source: 'sympla',
    citiesFailed: 1,
    totals: {
      listingTotal: 100,
      eventsScraped: 40,
      discardedFilter: 10,
      skippedFreshMongo: 5,
      savedFilteredOut: 2,
    },
  });
  expect(summary.expected).toBe(100);
  expect(summary.collected).toBe(40);
  expect(summary.skipped).toBe(17);
  expect(summary.failed).toBe(1);
});

test('enrichScraperRunForApi preenche mode e outcome', () => {
  const row = enrichScraperRunForApi({
    source: 'ticketmaker',
    trigger: 'cron',
    partial: true,
    totals: { discovered: 10, accepted: 8, skipped: 1, errors: 0 },
  });
  expect(row.mode).toBe('automatic');
  expect(row.outcomeStatus).toBe('partial');
  expect(row.summary.collected).toBe(8);
});

test('degraded status vira parcial', () => {
  expect(
    resolveScraperRunOutcomeStatus({
      source: 'ticketmaker',
      status: 'degraded',
      totals: { accepted: 1 },
    })
  ).toBe('partial');
});