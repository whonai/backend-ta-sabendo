import dotenv from 'dotenv';
import path from 'path';
import { connectDb } from '../db';
import { migrateEventNormalization } from '../services/events/migrateEventNormalization';

dotenv.config();
dotenv.config({ path: path.join(__dirname, '..', '..', '.env') });

async function main(): Promise<void> {
  await connectDb();
  const limit = Math.min(Number(process.env.MIGRATE_LIMIT || 20_000), 100_000);
  const result = await migrateEventNormalization(limit);
  // eslint-disable-next-line no-console
  console.log(
    `[migrate:normalize-events] scanned=${result.scanned} updated=${result.updated} pending_location→published=${result.publishedFromPendingLocation}`
  );
  process.exit(0);
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error(err);
  process.exit(1);
});