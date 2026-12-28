import { MongoClient } from 'mongodb';
import {
  createMongoCollectionEventStore,
  upsertEventWithEnrichment,
} from '../events/eventIngestionService';
import { DELETED_EVENTS_COLLECTION } from '../../models/deletedEvent';
import { legacyUnsetForBilheteriaDigital } from './legacyUnsetForBilheteriaDigital';

const EVENTS_SOURCE_EXTERNAL_ID_INDEX = 'events_source_external_id_unique';

export type BilheteriaDigitalMongoUpsertResult = {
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

async function ensureBilheteriaDigitalEventsIdempotencyIndex(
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

export async function upsertBilheteriaDigitalEventsToMongo(
  docs: Record<string, unknown>[],
  options?: { mongoUri?: string }
): Promise<BilheteriaDigitalMongoUpsertResult> {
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
    await ensureBilheteriaDigitalEventsIdempotencyIndex(client, dbName);
    const col = client.db(dbName).collection('events');

    const prepared = docs
      .map((doc) => {
        const externalId = String(doc.externalId || '').trim();
        if (!externalId) return null;
        return { doc, externalId };
      })
      .filter((row): row is { doc: Record<string, unknown>; externalId: string } => row !== null);

    skipped = docs.length - prepared.length;

    const store = createMongoCollectionEventStore(
      col as unknown as Parameters<typeof createMongoCollectionEventStore>[0],
      client
        .db(dbName)
        .collection(DELETED_EVENTS_COLLECTION) as unknown as Parameters<
        typeof createMongoCollectionEventStore
      >[1]
    );
    const unsetLegacy = {
      ...legacyUnsetForBilheteriaDigital(),
      filterReason: '' as const,
      vibeTags: '' as const,
    };

    for (const { doc } of prepared) {
      const status = String(doc.status || '');
      const result = await upsertEventWithEnrichment(doc, { store, unset: unsetLegacy });
      if (result.action === 'skip') {
        skipped += 1;
        continue;
      }
      if (status === 'published') savedPublished += 1;
      else if (status === 'pending_location') savedPendingLocation += 1;

      if (result.action === 'insert') upserted += 1;
      else {
        matched += 1;
        modified += 1;
      }
    }

    return { upserted, modified, matched, savedPublished, savedPendingLocation, skipped };
  } finally {
    await client.close().catch(() => undefined);
  }
}