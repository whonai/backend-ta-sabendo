/**
 * Classifica vibeTags em eventos existentes (respeita vibeTagsLocked).
 * Uso: npm run backfill:vibe-tags
 */
import dotenv from 'dotenv';
import path from 'path';
import mongoose from 'mongoose';
import { connectMongoForScript } from '../db/scriptMongoConnect';
import { classifyEventVibeTags } from '../utils/eventVibeTags';

dotenv.config();
dotenv.config({ path: path.join(__dirname, '..', '..', '.env') });

const BATCH_SIZE = 500;

function tagsEqual(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

async function main(): Promise<void> {
  await connectMongoForScript();

  const collection = mongoose.connection.db?.collection('events');
  if (!collection) throw new Error('Coleção events não encontrada');

  let processed = 0;
  let modified = 0;
  let batch = 0;
  let lastId: unknown = null;

  // eslint-disable-next-line no-constant-condition
  while (true) {
    const pageFilter: Record<string, unknown> = {
      $or: [{ vibeTagsLocked: { $ne: true } }, { vibeTagsLocked: { $exists: false } }],
    };
    if (lastId) pageFilter._id = { $gt: lastId };

    const docs = await collection
      .find(pageFilter)
      .sort({ _id: 1 })
      .project({ _id: 1, id: 1, date: 1, startTime: 1, category: 1, price: 1, isFree: 1, vibeTags: 1 })
      .limit(BATCH_SIZE)
      .toArray();

    if (docs.length === 0) break;
    lastId = docs[docs.length - 1]._id;

    const ops = [];
    for (const doc of docs) {
      const nextTags = classifyEventVibeTags(doc as Record<string, unknown>);
      const prevTags = Array.isArray(doc.vibeTags)
        ? doc.vibeTags.map((t: unknown) => String(t))
        : [];
      if (tagsEqual(prevTags, nextTags)) continue;
      ops.push({
        updateOne: {
          filter: { _id: doc._id },
          update: {
            $set: {
              vibeTags: nextTags,
              updatedAt: new Date().toISOString(),
            },
          },
        },
      });
    }

    if (ops.length > 0) {
      const result = await collection.bulkWrite(ops, { ordered: false });
      modified += result.modifiedCount ?? 0;
    }

    processed += docs.length;
    batch += 1;
    console.log(
      `[backfill:vibe-tags] lote=${batch} scanned=${docs.length} batchOps=${ops.length} modifiedTotal=${modified}`
    );

    if (docs.length < BATCH_SIZE) break;
  }

  console.log(`[backfill:vibe-tags] Concluído. Documentos visitados: ${processed}. Modificados: ${modified}.`);
  await mongoose.disconnect();
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});