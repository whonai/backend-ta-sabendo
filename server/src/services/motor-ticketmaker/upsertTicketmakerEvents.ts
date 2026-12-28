import { MongoClient, type AnyBulkWriteOperation, type Collection, type Document } from 'mongodb';
import pLimit from 'p-limit';
import { upsertEventWithEnrichment, type EventIngestionStore } from '../events/eventIngestionService';
import { DELETED_EVENTS_COLLECTION } from '../../models/deletedEvent';
import { legacyUnsetForTicketmaker } from './legacyUnsetForTicketmaker';

const EVENTS_SOURCE_EXTERNAL_ID_INDEX = 'events_source_external_id_unique';
const BULK_FLUSH_SIZE = 40;

export type TicketmakerMongoUpsertResult = {
  upserted: number;
  modified: number;
  matched: number;
  savedPublished: number;
  savedPendingLocation: number;
  skipped: number;
};

type MongoIngestionCollection = {
  find(filter: Record<string, unknown>): {
    limit(n: number): { toArray(): Promise<Record<string, unknown>[]> };
  };
  bulkWrite(
    operations: AnyBulkWriteOperation<Document>[],
    options?: { ordered?: boolean }
  ): Promise<{ upsertedCount?: number; modifiedCount?: number; matchedCount?: number }>;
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

async function ensureTicketmakerEventsIdempotencyIndex(
  client: MongoClient,
  dbName: string
): Promise<void> {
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

function createBulkFlushingEventStore(
  collection: MongoIngestionCollection,
  deletedEvents: Collection<Document>
): EventIngestionStore & { flush: () => Promise<void> } {
  const pending: AnyBulkWriteOperation<Document>[] = [];

  async function flush(): Promise<void> {
    if (pending.length === 0) return;
    const batch = pending.splice(0, pending.length);
    await collection.bulkWrite(batch, { ordered: false });
  }

  return {
    async findDeletedRecords(filter) {
      return deletedEvents.find(filter).toArray();
    },
    async findCandidates(filter) {
      return collection.find(filter).limit(500).toArray();
    },
    async write(id, doc, unset) {
      const update: Record<string, unknown> = { $set: doc };
      if (unset && Object.keys(unset).length > 0) update.$unset = unset;
      pending.push({
        updateOne: {
          filter: { id },
          update,
          upsert: true,
        },
      });
      if (pending.length >= BULK_FLUSH_SIZE) {
        await flush();
      }
    },
    flush,
  };
}

export async function upsertTicketmakerEventsToMongo(
  docs: Record<string, unknown>[],
  options?: { mongoUri?: string; concurrency?: number }
): Promise<TicketmakerMongoUpsertResult> {
  const uri = (options?.mongoUri ?? process.env.MONGODB_URI ?? '').trim();
  if (!uri) throw new Error('MONGODB_URI não configurada');

  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 25_000 });
  const concurrency = Math.min(6, Math.max(1, options?.concurrency ?? 4));
  const limit = pLimit(concurrency);

  let upserted = 0;
  let modified = 0;
  let matched = 0;
  let savedPublished = 0;
  let savedPendingLocation = 0;
  let skipped = 0;

  try {
    await client.connect();
    const dbName = dbNameFromUri(uri);
    await ensureTicketmakerEventsIdempotencyIndex(client, dbName);
    const col = client.db(dbName).collection('events') as unknown as MongoIngestionCollection;

    const prepared = docs
      .map((doc) => {
        const externalId = String(doc.externalId || '').trim();
        if (!externalId) return null;
        return { doc, externalId };
      })
      .filter((row): row is { doc: Record<string, unknown>; externalId: string } => row !== null);

    skipped = docs.length - prepared.length;

    const store = createBulkFlushingEventStore(
      col,
      client.db(dbName).collection(DELETED_EVENTS_COLLECTION)
    );
    const unsetLegacy = {
      ...legacyUnsetForTicketmaker(),
      filterReason: '' as const,
      vibeTags: '' as const,
    };

    await Promise.all(
      prepared.map(({ doc }) =>
        limit(async () => {
          const status = String(doc.status || '');
          const result = await upsertEventWithEnrichment(doc, { store, unset: unsetLegacy });
          if (result.action === 'skip') {
            skipped += 1;
            return;
          }
          if (status === 'published') savedPublished += 1;
          else if (status === 'pending_location') savedPendingLocation += 1;

          if (result.action === 'insert') upserted += 1;
          else {
            matched += 1;
            modified += 1;
          }
        })
      )
    );

    await store.flush();

    return { upserted, modified, matched, savedPublished, savedPendingLocation, skipped };
  } finally {
    await client.close().catch(() => undefined);
  }
}