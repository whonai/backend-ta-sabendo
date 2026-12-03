import dotenv from 'dotenv';
import path from 'path';
import { connectDb } from '../db';
import { backfillAllMunicipalities } from '../services/geo/backfillEventMunicipalities';

dotenv.config();
dotenv.config({ path: path.join(__dirname, '..', '..', '.env') });

async function main(): Promise<void> {
  await connectDb();
  const limit = Math.min(Number(process.env.BACKFILL_LIMIT || 10_000), 50_000);
  const result = await backfillAllMunicipalities(limit);
  // eslint-disable-next-line no-console
  console.log(
    `[backfill:municipalities] events scanned=${result.events.scanned} updated=${result.events.updated} · venues scanned=${result.venues.scanned} updated=${result.venues.updated}`
  );
  process.exit(0);
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error(err);
  process.exit(1);
});