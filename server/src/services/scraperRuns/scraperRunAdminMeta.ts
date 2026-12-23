export type ScraperRunMode = 'automatic' | 'manual';

export type ScraperRunOutcomeStatus = 'success' | 'partial' | 'error';

export type ScraperRunSummaryCounts = {
  expected: number;
  collected: number;
  skipped: number;
  failed: number;
  failureHint?: string;
};

type TriggerLike = 'manual' | 'cron' | 'local' | string | undefined;

type TotalsLike = Record<string, number | undefined>;

export type ScraperRunDocLike = {
  source?: string;
  trigger?: TriggerLike;
  finishedAt?: string;
  partial?: boolean;
  status?: string;
  circuitBreakerStopped?: boolean;
  citiesFailed?: number;
  citiesSucceeded?: number;
  totals?: TotalsLike;
  handleCount?: number;
  mode?: ScraperRunMode;
  outcomeStatus?: ScraperRunOutcomeStatus;
  summary?: ScraperRunSummaryCounts;
};

export const ALL_SCRAPER_RUN_SOURCES = [
  'sympla',
  'api_football',
  'sesc',
  'ticketmaker',
  'arena_fontenova',
  'pida',
  'instagram_radar',
  'shotgun',
  'clickfeira',
  'ingresse',
  'bilheteria_digital',
] as const;

export function resolveScraperRunMode(trigger: TriggerLike): ScraperRunMode {
  if (trigger === 'manual' || trigger === 'local') return 'manual';
  return 'automatic';
}

function num(t: TotalsLike | undefined, key: string): number {
  const v = t?.[key];
  return typeof v === 'number' && Number.isFinite(v) ? v : 0;
}

export function buildScraperRunSummaryCounts(doc: ScraperRunDocLike): ScraperRunSummaryCounts {
  const source = doc.source ?? '';
  const t = doc.totals ?? {};

  if (source === 'sympla') {
    const expected = num(t, 'listingTotal');
    const collected = num(t, 'eventsScraped') || num(t, 'savedPublished') + num(t, 'savedPendingLocation');
    const skipped =
      num(t, 'discardedFilter') + num(t, 'skippedFreshMongo') + num(t, 'savedFilteredOut');
    const failed = doc.citiesFailed ?? 0;
    let failureHint: string | undefined;
    if (doc.circuitBreakerStopped) failureHint = 'Circuit breaker (Sympla)';
    else if (failed > 0) failureHint = `${failed} cidade(s) com falha`;
    return { expected, collected, skipped, failed, failureHint };
  }

  if (source === 'instagram_radar') {
    const expected = doc.handleCount ?? 0;
    const collected = num(t, 'eventsCreated');
    const skipped = num(t, 'emptyRuns');
    const failed = num(t, 'profilesFailed');
    return {
      expected,
      collected,
      skipped,
      failed,
      failureHint: failed > 0 ? `${failed} perfil(is) com falha` : undefined,
    };
  }

  if (source === 'instagram_radar_run_log') {
    const analyzed = num(t, 'totalCollected') + num(t, 'alreadyInDb');
    const collected = num(t, 'pendingCreated');
    const skipped = num(t, 'alreadyInDb');
    return {
      expected: analyzed || (doc.handleCount ?? 0),
      collected,
      skipped,
      failed: 0,
      failureHint:
        analyzed > 0 && collected === 0
          ? 'Nenhum evento novo na fila nesta rodada'
          : undefined,
    };
  }

  if (source === 'api_football') {
    const expected = num(t, 'fixturesFetched');
    const collected = num(t, 'mapped') || num(t, 'upserted') + num(t, 'modified');
    const skipped = num(t, 'skipped');
    const failed = 0;
    return { expected, collected, skipped, failed };
  }

  const expected =
    num(t, 'discovered') || num(t, 'listed') || num(t, 'listingTotal') || num(t, 'fetched');
  const collected =
    num(t, 'accepted') ||
    num(t, 'savedPublished') ||
    num(t, 'fetched') ||
    num(t, 'eventsScraped');
  const skipped =
    num(t, 'skipped') +
    num(t, 'skippedUnchanged') +
    num(t, 'discardedFilter') +
    num(t, 'skippedFreshMongo');
  const failed = num(t, 'errors') + num(t, 'challengeErrors') + (doc.citiesFailed ?? 0);
  let failureHint: string | undefined;
  if (num(t, 'challengeErrors') > 0) failureHint = 'Bloqueio / challenge na origem';
  else if (num(t, 'errors') > 0) failureHint = `${num(t, 'errors')} erro(s) na coleta`;

  return { expected, collected, skipped, failed, failureHint };
}

export function resolveScraperRunOutcomeStatus(doc: ScraperRunDocLike): ScraperRunOutcomeStatus {
  if (doc.source === 'instagram_radar_run_log') {
    const t = doc.totals ?? {};
    const analyzed = num(t, 'totalCollected') + num(t, 'alreadyInDb');
    const collected = num(t, 'pendingCreated');
    if (analyzed > 0 && collected === 0) return 'partial';
    return 'success';
  }
  if (doc.partial === true) return 'partial';
  const status = doc.status?.trim().toLowerCase();
  if (status === 'error' || status === 'failed') return 'error';
  if (status === 'partial' || status === 'degraded') return 'partial';

  const summary = doc.summary ?? buildScraperRunSummaryCounts(doc);
  if (doc.circuitBreakerStopped) return 'error';
  if ((doc.citiesFailed ?? 0) > 0 && (doc.citiesSucceeded ?? 0) === 0) return 'error';
  if (summary.failed > 0 && summary.collected === 0) return 'error';
  if ((doc.citiesFailed ?? 0) > 0 || summary.failed > 0) return 'partial';

  return 'success';
}

/** Campos extras gravados na collection (não quebram leitores antigos). */
export function buildScraperRunPersistMeta(doc: ScraperRunDocLike): {
  mode: ScraperRunMode;
  outcomeStatus: ScraperRunOutcomeStatus;
  summary: ScraperRunSummaryCounts;
} {
  const summary = buildScraperRunSummaryCounts(doc);
  return {
    mode: resolveScraperRunMode(doc.trigger),
    outcomeStatus: resolveScraperRunOutcomeStatus({ ...doc, summary }),
    summary,
  };
}

export function enrichScraperRunForApi<T extends ScraperRunDocLike>(doc: T): T & {
  mode: ScraperRunMode;
  outcomeStatus: ScraperRunOutcomeStatus;
  summary: ScraperRunSummaryCounts;
} {
  const summary = doc.summary ?? buildScraperRunSummaryCounts(doc);
  const mode = doc.mode ?? resolveScraperRunMode(doc.trigger);
  const outcomeStatus =
    doc.outcomeStatus ?? resolveScraperRunOutcomeStatus({ ...doc, summary });
  return { ...doc, mode, outcomeStatus, summary };
}