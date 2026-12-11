import { validateInstagramRadarMediaUrl } from './instagramRadarUrlCollectPresentation';
import {
  runInstagramUrlFlyerIngest,
  type InstagramUrlFlyerIngestResponse,
} from './instagramUrlFlyerIngestService';
import { parseInstagramRadarOverrideUrlsEnv, splitInstagramUrlQueueInput } from './instagramUrlQueueInput';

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
  items: InstagramRadarOverrideUrlItemResult[];
};

function skippedDuplicatesFromIngest(res: InstagramUrlFlyerIngestResponse): number {
  return (res.skippedAlreadyRegistered ?? 0) + (res.updatedPendingDuplicates ?? 0);
}

export async function processInstagramRadarOverrideUrls(
  rawInput: string
): Promise<InstagramRadarOverrideUrlsBatchResult> {
  const urls = splitInstagramUrlQueueInput(rawInput);
  const items: InstagramRadarOverrideUrlItemResult[] = [];
  let pendingCreated = 0;
  let skippedDuplicates = 0;
  let urlsProcessed = 0;
  let urlsFailed = 0;
  let urlsInvalid = 0;

  for (const url of urls) {
    const validation = validateInstagramRadarMediaUrl(url);
    if (!validation.ok) {
      urlsInvalid += 1;
      items.push({ url, status: 'invalid', message: validation.message });
      continue;
    }

    try {
      const ingest = await runInstagramUrlFlyerIngest(url);
      const skipped = skippedDuplicatesFromIngest(ingest);
      pendingCreated += ingest.pendingCreated ?? 0;
      skippedDuplicates += skipped;
      urlsProcessed += 1;
      items.push({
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
      });
      // eslint-disable-next-line no-console
      console.log(
        `[Instagram][Radar][OverrideUrl] OK ${ingest.canonicalUrl} — pending=${ingest.pendingCreated} dup=${skipped}`
      );
    } catch (err: unknown) {
      urlsFailed += 1;
      const message = err instanceof Error ? err.message : String(err);
      items.push({ url, status: 'failed', message });
      // eslint-disable-next-line no-console
      console.error(`[Instagram][Radar][OverrideUrl] FALHA ${url}: ${message}`);
    }
  }

  return {
    urlsRequested: urls.length,
    urlsProcessed,
    urlsFailed,
    urlsInvalid,
    pendingCreated,
    skippedDuplicates,
    items,
  };
}

export async function processInstagramRadarOverrideUrlsFromEnv(
  env: NodeJS.ProcessEnv = process.env
): Promise<InstagramRadarOverrideUrlsBatchResult | null> {
  const urls = parseInstagramRadarOverrideUrlsEnv(env.INSTAGRAM_RADAR_OVERRIDE_URLS);
  if (urls.length === 0) return null;
  return processInstagramRadarOverrideUrls(urls.join('\n'));
}