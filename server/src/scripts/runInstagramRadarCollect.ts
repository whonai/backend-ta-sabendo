import path from 'path';
import dotenv from 'dotenv';

dotenv.config();
dotenv.config({ path: path.join(__dirname, '..', '..', '.env') });

import { connectDb } from '../db';
import { runInstagramRadarCollectBatch } from '../services/instagram/instagramRadarCollectRunner';
import { aggregateRadarBatchRunMetrics } from '../services/instagram/aggregateRadarBatchRunMetrics';
import { finalizeInstagramRadarScraperRunReport } from '../services/instagram/instagramRadarScraperRunReport';
import { persistRadarRunLog } from '../services/instagram/persistRadarRunLog';
import { processInstagramUrlQueueForRadarCron } from '../services/instagram/instagramUrlQueueService';

async function main(): Promise<void> {
  await connectDb();
  const startedAtMs = Date.now();
  const startedAt = new Date(startedAtMs).toISOString();
  const batch = await runInstagramRadarCollectBatch();
  const urlQueue = await processInstagramUrlQueueForRadarCron();
  const finishedAt = new Date();
  await finalizeInstagramRadarScraperRunReport(batch, startedAt);
  const metrics = aggregateRadarBatchRunMetrics(batch);
  await persistRadarRunLog({
    executedAt: finishedAt,
    durationMs: finishedAt.getTime() - startedAtMs,
    handleCount: batch.results.length,
    ...metrics,
  });
  // eslint-disable-next-line no-console
  console.log(
    `[Instagram][Radar] Lote concluído: ${batch.results.length} perfil(is)` +
      (batch.fromEnvOverride ? ' (INSTAGRAM_TEST_HANDLES)' : '')
  );
  for (const r of batch.results) {
    // eslint-disable-next-line no-console
    console.log(
      `  · @${r.handle}: eventos=${r.eventsCreated}, vazio=${r.emptyRun ? 'sim' : 'não'}` +
        (r.autoPaused ? ' [pausado auto]' : '')
    );
  }
  if (urlQueue.processed.length > 0 || urlQueue.remainingQueued > 0) {
    const ok = urlQueue.processed.filter((p) => p.status === 'done').length;
    const fail = urlQueue.processed.filter((p) => p.status === 'failed').length;
    // eslint-disable-next-line no-console
    console.log(
      `[Instagram][UrlQueue] Lote cron: processadas=${urlQueue.processed.length} (ok=${ok}, falha=${fail})` +
        ` · ainda na fila=${urlQueue.remainingQueued}` +
        (urlQueue.staleReleased > 0 ? ` · reenfileiradas_travadas=${urlQueue.staleReleased}` : '')
    );
  }
  process.exit(0);
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error(err);
  process.exit(1);
});