import { validateInstagramRadarMediaUrl } from './instagramRadarUrlCollectPresentation';
import {
  runInstagramUrlFlyerIngest,
  type InstagramUrlFlyerIngestResponse,
} from './instagramUrlFlyerIngestService';
import { parseInstagramRadarOverrideUrlsEnv, splitInstagramUrlQueueInput } from './instagramUrlQueueInput';
import { getInstagramRadarPipelineLimiter } from '../../utils/controlledConcurrency';
import type { FlyerPersistItemLog } from '../events/flyerPersistStructuredLog';

export type InstagramRadarOverrideUrlItemResult =
  | {
      url: string;
      status: 'done';
      canonicalUrl: string;
      pendingCreated: number;
      skippedDuplicates: number;
      ingest: Pick<
        InstagramUrlFlyerIngestResponse,
        'mediaKind' | 'shortcode' | 'imagesProcessed' | 'code' | 'message'
      >;
    }
  | {
      url: string;
      status: 'failed' | 'invalid';
      message: string;
    };

export type InstagramRadarOverrideUrlsBatchResult = {
  urlsRequested: number;
  urlsProcessed: number;
  urlsFailed: number;
  urlsInvalid: number;
  pendingCreated: number;
  skippedDuplicates: number;
  updatedPending: number;
  discarded: number;
  persistErrors: number;
  imagesProcessed: number;
  itemLogs: FlyerPersistItemLog[];
  items: InstagramRadarOverrideUrlItemResult[];
};

function skippedDuplicatesFromIngest(res: InstagramUrlFlyerIngestResponse): number {
  return (res.skippedAlreadyRegistered ?? 0) + (res.updatedPendingDuplicates ?? 0);
}

async function processOneOverrideUrl(url: string): Promise<{
  item: InstagramRadarOverrideUrlItemResult;
  tally: {
    pendingCreated: number;
    skippedDuplicates: number;
    updatedPending: number;
    discarded: number;
    persistErrors: number;
    imagesProcessed: number;
    itemLogs: FlyerPersistItemLog[];
    urlsProcessed: number;
    urlsFailed: number;
    urlsInvalid: number;
  };
}> {
  const validation = validateInstagramRadarMediaUrl(url);
  if (!validation.ok) {
    // eslint-disable-next-line no-console
    console.warn(`[Instagram][Radar][OverrideUrl] INVÁLIDA ${url}: ${validation.message}`);
    return {
      item: { url, status: 'invalid', message: validation.message },
      tally: {
        pendingCreated: 0,
        skippedDuplicates: 0,
        updatedPending: 0,
        discarded: 0,
        persistErrors: 0,
        imagesProcessed: 0,
        itemLogs: [],
        urlsProcessed: 0,
        urlsFailed: 0,
        urlsInvalid: 1,
      },
    };
  }

  try {
    const ingest = await runInstagramUrlFlyerIngest(url);
    const skippedPublished = ingest.skippedAlreadyRegistered ?? 0;
    const updatedPending = ingest.updatedPendingDuplicates ?? 0;
    const skipped = skippedDuplicatesFromIngest(ingest);
    // eslint-disable-next-line no-console
    console.log(
      `[Instagram][Radar][OverrideUrl] OK ${ingest.canonicalUrl} — imagens=${ingest.imagesProcessed}` +
        ` novo=${ingest.pendingCreated} atualizado=${updatedPending} pulado=${skippedPublished}`
    );
    return {
      item: {
        url,
        status: 'done',
        canonicalUrl: ingest.canonicalUrl,
        pendingCreated: ingest.pendingCreated ?? 0,
        skippedDuplicates: skipped,
        ingest: {
          mediaKind: ingest.mediaKind,
          shortcode: ingest.shortcode,
          imagesProcessed: ingest.imagesProcessed,
          code: ingest.code,
          message: ingest.message,
        },
      },
      tally: {
        pendingCreated: ingest.pendingCreated ?? 0,
        skippedDuplicates: skipped,
        updatedPending,
        discarded: ingest.discarded ?? 0,
        persistErrors: ingest.persistErrors ?? 0,
        imagesProcessed: ingest.imagesProcessed,
        itemLogs: ingest.itemLogs ?? [],
        urlsProcessed: 1,
        urlsFailed: 0,
        urlsInvalid: 0,
      },
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    // eslint-disable-next-line no-console
    console.error(`[Instagram][Radar][OverrideUrl] FALHA ${url}: ${message}`);
    return {
      item: { url, status: 'failed', message },
      tally: {
        pendingCreated: 0,
        skippedDuplicates: 0,
        updatedPending: 0,
        discarded: 0,
        persistErrors: 1,
        imagesProcessed: 0,
        itemLogs: [],
        urlsProcessed: 0,
        urlsFailed: 1,
        urlsInvalid: 0,
      },
    };
  }
}

export async function processInstagramRadarOverrideUrls(
  rawInput: string
): Promise<InstagramRadarOverrideUrlsBatchResult> {
  const urls = splitInstagramUrlQueueInput(rawInput);
  const limit = getInstagramRadarPipelineLimiter();
  const outcomes = await Promise.all(
    urls.map((url) => limit(() => processOneOverrideUrl(url)))
  );

  const items = outcomes.map((o) => o.item);
  const batch: InstagramRadarOverrideUrlsBatchResult = {
    urlsRequested: urls.length,
    urlsProcessed: 0,
    urlsFailed: 0,
    urlsInvalid: 0,
    pendingCreated: 0,
    skippedDuplicates: 0,
    updatedPending: 0,
    discarded: 0,
    persistErrors: 0,
    imagesProcessed: 0,
    itemLogs: [],
    items,
  };

  for (const { tally } of outcomes) {
    batch.urlsProcessed += tally.urlsProcessed;
    batch.urlsFailed += tally.urlsFailed;
    batch.urlsInvalid += tally.urlsInvalid;
    batch.pendingCreated += tally.pendingCreated;
    batch.skippedDuplicates += tally.skippedDuplicates;
    batch.updatedPending += tally.updatedPending;
    batch.discarded += tally.discarded;
    batch.persistErrors += tally.persistErrors;
    batch.imagesProcessed += tally.imagesProcessed;
    batch.itemLogs.push(...tally.itemLogs);
  }

  return batch;
}

export async function processInstagramRadarOverrideUrlsFromEnv(
  env: NodeJS.ProcessEnv = process.env
): Promise<InstagramRadarOverrideUrlsBatchResult | null> {
  const urls = parseInstagramRadarOverrideUrlsEnv(env.INSTAGRAM_RADAR_OVERRIDE_URLS);
  if (urls.length === 0) return null;
  return processInstagramRadarOverrideUrls(urls.join('\n'));
}