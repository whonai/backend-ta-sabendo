/**
 * Migra categorias legadas no Mongo (slugs antigos e rótulos humanos desatualizados).
 * Uso: npm run backfill:categories
 */
import dotenv from 'dotenv';
import path from 'path';
import mongoose from 'mongoose';
import { connectMongoForScript } from '../db/scriptMongoConnect';
import { invalidatePublicEventsListCache } from '../services/events/publicEventsListCache';

dotenv.config();
dotenv.config({ path: path.join(__dirname, '..', '..', '.env') });

const CATEGORY_RENAMES: Record<string, string> = {
  teatro_arte: 'cultura',
  ar_livre: 'esporte',
  Cultura: 'cultura',
  'Arte & Teatro': 'cultura',
  Infantil: 'infantil',
  Kids: 'infantil',
  Palestra: 'palestras',
  Espiritualidade: 'espiritualidade',
  'Fé & Espiritualidade': 'espiritualidade',
  'Shows & Festas': 'shows',
  gastronomico: 'gastronomia',
};

const BATCH_SIZE = 500;

async function main(): Promise<void> {
  await connectMongoForScript();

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

  console.log(`[backfill:categories] Concluído. Total atualizado: ${totalUpdated}`);
  invalidatePublicEventsListCache();
  console.log('[backfill:categories] publicEventsListCache invalidado (processo local).');
  await mongoose.disconnect();
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});