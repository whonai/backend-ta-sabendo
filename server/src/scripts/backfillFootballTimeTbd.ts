/**
 * Corrige jogos futuros de futebol com horário placeholder (00:00–09:59 em Bahia).
 * Uso: npm run backfill:football-time-tbd
 */
import dotenv from 'dotenv';
import path from 'path';
import { backfillFutureApiFootballTimeTbd } from '../services/motor-football/backfillApiFootballTimeTbd';
import { invalidatePublicEventsListCache } from '../services/events/publicEventsListCache';

dotenv.config();
dotenv.config({ path: path.join(__dirname, '..', '..', '.env') });

async function main(): Promise<void> {
  const result = await backfillFutureApiFootballTimeTbd();
  console.log(
    `[backfill:football-time-tbd] scanned=${result.scanned} updated=${result.updated}`
  );
  invalidatePublicEventsListCache();
  console.log('[backfill:football-time-tbd] publicEventsListCache invalidado (processo local).');
  process.exit(0);
}

main().catch((err) => {
  console.error('[backfill:football-time-tbd] erro:', err);
  process.exit(1);
});