/**
 * Recupera eventos Instagram que estavam em `pending` mas viraram `unconfirmed`
 * após `realignAllEventEngagement` no boot do servidor.
 *
 * Uso: npm run migrate:restore-instagram-pending
 *      npm run migrate:restore-instagram-pending -- --dry-run
 */
import 'dotenv/config';
import mongoose from 'mongoose';
import EventModel from '../models/event';

const LOG_PREFIX = '[migrate:restore-instagram-pending]';

const RESTORE_FILTER = {
  source: 'instagram',
  status: 'unconfirmed',
  confirmationsCount: { $lte: 0 },
  disputesCount: { $lte: 0 },
} as const;

async function main(): Promise<void> {
  const dryRun = process.argv.includes('--dry-run');
  const uri = (process.env.MONGODB_URI ?? '').trim();
  if (!uri) {
    throw new Error('MONGODB_URI ausente');
  }

  await mongoose.connect(uri);
  const matched = await EventModel.countDocuments(RESTORE_FILTER);
  console.log(`${LOG_PREFIX} encontrados=${matched} dryRun=${dryRun}`);

  if (dryRun || matched === 0) {
    await mongoose.disconnect();
    return;
  }

  const now = new Date().toISOString();
  const result = await EventModel.updateMany(RESTORE_FILTER, {
    $set: { status: 'pending', updatedAt: now },
  });

  console.log(
    `${LOG_PREFIX} modificados=${result.modifiedCount} pending total=${await EventModel.countDocuments({ status: 'pending' })}`
  );
  await mongoose.disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});