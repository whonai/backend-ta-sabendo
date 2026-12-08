import { MongoClient, MongoBulkWriteError, type Collection, type Document } from 'mongodb';
import { legacyUnsetForApiFootball } from './legacyUnsetForApiFootball';

const EVENTS_SOURCE_EXTERNAL_ID_INDEX = 'events_source_external_id_unique';

export type ApiFootballMongoUpsertResult = {
  upserted: number;
  modified: number;
  matched: number;
  savedPublished: number;
  savedPendingLocation: number;
  skipped: number;
};

function dbNameFromUri(uri: string): string {
  const fromEnv = process.env.MONGODB_DB?.trim();
  if (fromEnv) return fromEnv;
  try {
    const path = new URL(uri.replace('mongodb+srv://', 'https://').replace('mongodb://', 'https://'))
      .pathname;
    const name = path.replace(/^\//, '').split('?')[0];
    if (name) return name;
  } catch {
    /* ignore */
  }
  return 'ta_rolando';
}

async function ensureFootballEventsIdempotencyIndex(client: MongoClient, dbName: string): Promise<void> {
  const col = client.db(dbName).collection('events');
  await col.createIndex(
    { source: 1, externalId: 1 },
    {
      unique: true,
      name: EVENTS_SOURCE_EXTERNAL_ID_INDEX,
      partialFilterExpression: { externalId: { $type: 'string' } },
    }
  );
}

async function loadVibeTagsLockedExternalIds(
  col: Collection<Document>,
  externalIds: string[]
): Promise<Set<string>> {
  if (externalIds.length === 0) return new Set();
  const rows = await col
    .find(
      {
        source: 'api_football',
        externalId: { $in: externalIds },
        vibeTagsLocked: true,
      },
      { projection: { externalId: 1 } }
    )
    .toArray();
  return new Set(
    rows.map((row) => String((row as { externalId?: string }).externalId || '')).filter(Boolean)
  );
}

type FootballBulkUpdate = {
  updateOne: {
    filter: { source: 'api_football'; externalId: string };
    update: Document;
    upsert: true;
  };
};

export async function upsertApiFootballEventsToMongo(
  docs: Record<string, unknown>[],
  options?: { mongoUri?: string }
): Promise<ApiFootballMongoUpsertResult> {
  const uri = (options?.mongoUri ?? process.env.MONGODB_URI ?? '').trim();
  if (!uri) throw new Error('MONGODB_URI não configurada');

  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 25_000 });

  let upserted = 0;
  let modified = 0;
  let matched = 0;
  let savedPublished = 0;
  let savedPendingLocation = 0;
  let skipped = 0;

  try {
    await client.connect();
    const dbName = dbNameFromUri(uri);
    await ensureFootballEventsIdempotencyIndex(client, dbName);
    const col = client.db(dbName).collection('events');

    const prepared = docs
      .map((doc) => {
        const externalId = String(doc.externalId || '').trim();
        if (!externalId) return null;
        return { doc, externalId };
      })
      .filter((row): row is { doc: Record<string, unknown>; externalId: string } => row !== null);

    skipped = docs.length - prepared.length;

    const lockedIds = await loadVibeTagsLockedExternalIds(
      col,
      prepared.map((row) => row.externalId)
    );

    const unsetLegacy = legacyUnsetForApiFootball();
    const ops: FootballBulkUpdate[] = [];

    for (const { doc, externalId } of prepared) {
      const status = String(doc.status || '');
      if (status === 'published') savedPublished += 1;
      else if (status === 'pending_location') savedPendingLocation += 1;

      const insertOnly = {
        id: doc.id,
        createdAt: doc.createdAt,
      };
      const { id: _id, createdAt: _createdAt, vibeTags, ...setFields } = doc;

      const $set: Record<string, unknown> = { ...setFields };
      if (!lockedIds.has(externalId) && Array.isArray(vibeTags)) {
        $set.vibeTags = vibeTags;
      }

      ops.push({
        updateOne: {
          filter: { source: 'api_football', externalId },
          update: {
            $set: $set as Document,
            $setOnInsert: insertOnly,
            $unset: { ...unsetLegacy, filterReason: '' },
          },
          upsert: true,
        },
      });
    }

    if (ops.length > 0) {
      try {
        const bulk = await col.bulkWrite(ops, { ordered: false });
        upserted = bulk.upsertedCount ?? 0;
        modified = bulk.modifiedCount ?? 0;
        matched = bulk.matchedCount ?? 0;
      } catch (err: unknown) {
        if (err instanceof MongoBulkWriteError && err.result) {
          upserted = err.result.upsertedCount ?? 0;
          modified = err.result.modifiedCount ?? 0;
          matched = err.result.matchedCount ?? 0;
          const writeErrors = err.writeErrors;
          const nFailed = Array.isArray(writeErrors) ? writeErrors.length : writeErrors ? 1 : 0;
          if (nFailed > 0) {
            console.warn(
              `[collect:football] bulkWrite parcial: ${nFailed} erro(s); upsert=${upserted} modified=${modified}`
            );
          }
        } else {
          throw err;
        }
      }
    }

    return { upserted, modified, matched, savedPublished, savedPendingLocation, skipped };
  } finally {
    await client.close();
  }
}