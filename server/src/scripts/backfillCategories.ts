/**
 * Migra slugs legados de categoria no Mongo (`teatro_arte` → `cultura`, `ar_livre` → `esporte`).
 * Uso: npm run backfill:categories
 */
import dotenv from 'dotenv';
import path from 'path';
import mongoose from 'mongoose';
import { connectDb } from '../db';
import { invalidatePublicEventsListCache } from '../services/events/publicEventsListCache';

dotenv.config();
dotenv.config({ path: path.join(__dirname, '..', '..', '.env') });

const CATEGORY_RENAMES: Record<string, string> = {
  teatro_arte: 'cultura',
  ar_livre: 'esporte',
};

const BATCH_SIZE = 500;

async function main(): Promise<void> {
  await connectDb();

  const collection = mongoose.connection.db?.collection('events');
  if (!collection) throw new Error('Coleção events não encontrada');

  let totalUpdated = 0;

  for (const [from, to] of Object.entries(CATEGORY_RENAMES)) {
    let batch = 0;
    // eslint-disable-next-line no-constant-condition
    while (true) {
      const docs = await collection
        .find({ category: from })
        .project({ _id: 1 })
        .limit(BATCH_SIZE)
        .toArray();

      if (docs.length === 0) break;

      const ops = docs.map((doc) => ({
        updateOne: {
          filter: { _id: doc._id },
          update: { $set: { category: to, updatedAt: new Date().toISOString() } },
        },
      }));

      const result = await collection.bulkWrite(ops, { ordered: false });
      const modified = result.modifiedCount ?? 0;
      totalUpdated += modified;
      batch += 1;
      console.log(
        `[backfill:categories] ${from} → ${to} lote=${batch} matched=${docs.length} modified=${modified}`
      );
    }
  }

  invalidatePublicEventsListCache();
  console.log(`[backfill:categories] Concluído. Total atualizado: ${totalUpdated}`);
  await mongoose.disconnect();
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});