import { v4 as uuidv4 } from 'uuid';
import InstagramCollectionJobModel from '../../models/instagramCollectionJob';
import { emptyCollectionSummary } from './collectionCycleTypes';
import {
  runInstagramRadarCollectByUrl,
  type InstagramRadarUrlCollectResponse,
} from './instagramRadarCollectByUrl';

async function patchJob(id: string, patch: Record<string, unknown>): Promise<void> {
  await InstagramCollectionJobModel.findOneAndUpdate(
    { id },
    { ...patch, updatedAt: new Date().toISOString() }
  );
}

function radarCollectErrorPayload(err: unknown): InstagramRadarUrlCollectResponse {
  const code =
    err && typeof err === 'object' && 'code' in err
      ? String((err as { code: unknown }).code)
      : 'radar_url_collect_failed';
  const message = err instanceof Error ? err.message : String(err);
  return {
    success: false,
    code,
    message,
    mediaKind: 'post',
    canonicalUrl: '',
    shortcode: '',
    resultStatus: 'error',
    events: [],
    summary: emptyCollectionSummary(),
  };
}

export async function createInstagramRadarUrlCollectJob(): Promise<string> {
  const now = new Date().toISOString();
  const id = uuidv4();
  await InstagramCollectionJobModel.create({
    id,
    status: 'queued',
    jobKind: 'instagram_radar_url',
    summary: emptyCollectionSummary(),
    runs: 0,
    createdAt: now,
    updatedAt: now,
  });
  return id;
}

export function runInstagramRadarUrlCollectJobInBackground(
  jobId: string,
  rawUrl: string,
  options?: { forceReprocess?: boolean }
): void {
  void (async () => {
    const t0 = Date.now();
    // eslint-disable-next-line no-console
    console.log(`[Instagram][RadarUrl] job=${jobId} iniciado url=${rawUrl.slice(0, 120)}`);
    await patchJob(jobId, { status: 'running' });
    try {
      const payload = await runInstagramRadarCollectByUrl(rawUrl, options);
      await patchJob(jobId, {
        status: 'completed',
        summary: payload.summary,
        result: payload,
        runs: 1,
        completedAt: new Date().toISOString(),
      });
      // eslint-disable-next-line no-console
      console.log(
        `[Instagram][RadarUrl] job=${jobId} concluído em ${Date.now() - t0}ms status=${payload.resultStatus} code=${payload.code}`
      );
    } catch (err: unknown) {
      const payload = radarCollectErrorPayload(err);
      const message = err instanceof Error ? err.message : String(err);
      // eslint-disable-next-line no-console
      console.error(
        `[Instagram][RadarUrl] job=${jobId} falhou em ${Date.now() - t0}ms: ${message}`
      );
      await patchJob(jobId, {
        status: 'completed',
        summary: payload.summary,
        result: payload,
        error: message,
        runs: 1,
        completedAt: new Date().toISOString(),
      });
    }
  })();
}