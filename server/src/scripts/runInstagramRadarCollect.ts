import path from 'path';
import dotenv from 'dotenv';

dotenv.config();
dotenv.config({ path: path.join(__dirname, '..', '..', '.env') });

import { connectDb } from '../db';
import { runInstagramRadarCollectBatch } from '../services/instagram/instagramRadarCollectRunner';

async function main(): Promise<void> {
  await connectDb();
  const batch = await runInstagramRadarCollectBatch();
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