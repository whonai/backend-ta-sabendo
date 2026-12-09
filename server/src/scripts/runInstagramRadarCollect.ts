import path from 'path';
import dotenv from 'dotenv';

dotenv.config();
dotenv.config({ path: path.join(__dirname, '..', '..', '.env') });

import { connectDb } from '../db';
import { runInstagramRadarCollectBatch } from '../services/instagram/instagramRadarCollectRunner';
import { aggregateRadarBatchRunMetrics } from '../services/instagram/aggregateRadarBatchRunMetrics';
import { finalizeInstagramRadarScraperRunReport } from '../services/instagram/instagramRadarScraperRunReport';
import { persistRadarRunLog } from '../services/instagram/persistRadarRunLog';

async function main(): Promise<void> {
  await connectDb();
  const startedAtMs = Date.now();
  const startedAt = new Date(startedAtMs).toISOString();
  const batch = await runInstagramRadarCollectBatch();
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
  process.exit(0);
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error(err);
  process.exit(1);
});