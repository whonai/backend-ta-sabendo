import type { Collection } from 'mongodb';
import { MongoServerError } from 'mongodb';
import type { MongoIndexSpec } from './eventCollectionIndexSpecs';

function indexKeysEqual(
  existing: Record<string, unknown>,
  desired: MongoIndexSpec['key']
): boolean {
  return JSON.stringify(existing) === JSON.stringify(desired);
}

/** createIndex idempotente; tolera índice legado com mesmo nome/chave. */
export async function ensureCollectionIndex(
  collection: Collection,
  spec: MongoIndexSpec
): Promise<string> {
  const indexName = spec.options.name;
  try {
    return await collection.createIndex(spec.key, spec.options);
  } catch (err) {
    if (
      err instanceof MongoServerError &&
      err.code === 86 &&
      typeof indexName === 'string'
    ) {
      const indexes = await collection.indexes();
      const existing = indexes.find((idx) => idx.name === indexName);
      if (existing && indexKeysEqual(existing.key as Record<string, unknown>, spec.key)) {
        console.log(
          `[indexes] ${collection.collectionName} → ${indexName} (já existe, mantendo)`
        );
        return indexName;
      }
    }
    throw err;
  }
}