import { MongoClient, type Collection, type Document } from 'mongodb';
import type { NormalizedSymplaEvent } from './types.js';
import {
  EVENTS_CITY_SLUG_UPDATED_AT_INDEX,
  EVENTS_EXPIRES_TTL_INDEX,
  EVENTS_EXPIRES_TTL_SECONDS,
  SOURCE_EXTERNAL_ID_INDEX,
  symplaEventToEventsCollectionDoc,
  symplaIngestMongoUpdate,
  symplaEventToFilteredOutDoc,
} from './eventsCollectionSchema.js';
import { enrichSymplaEventGeo } from './symplaGeocodeEnrich.js';
import type { SymplaQuarantinedEvent } from './symplaQuarantine.js';

export type SymplaMongoUpsertResult = {
  upserted: number;
  modified: number;
  matched: number;
  savedPublished: number;
  savedPendingLocation: number;
  savedFilteredOut: number;
};

export type SymplaMongoUpsertOptions = {
  mongoUri?: string;
  quarantined?: SymplaQuarantinedEvent[];
};

function normalizeUpsertOptions(
  options?: string | SymplaMongoUpsertOptions
): SymplaMongoUpsertOptions {
  if (typeof options === 'string') return { mongoUri: options };
  return options ?? {};
}

const SCRAPER_RUNS_TTL_INDEX = 'scraper_runs_created_at_ttl';
const SCRAPER_RUNS_TTL_SECONDS = 30 * 86_400;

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

export { computeSymplaEventExpiresAt, symplaEventToEventsCollectionDoc } from './eventsCollectionSchema.js';

export async function ensureScraperRunsIndexes(client: MongoClient, dbName: string): Promise<void> {
  const col = client.db(dbName).collection('scraper_runs');
  try {
    await col.createIndex(
      { createdAt: 1 },
      {
        name: SCRAPER_RUNS_TTL_INDEX,
        expireAfterSeconds: SCRAPER_RUNS_TTL_SECONDS,
      }
    );
  } catch {
    /* índice já existe */
  }
}

export async function ensureSymplaEventsIndexes(client: MongoClient, dbName: string): Promise<void> {
  const col = client.db(dbName).collection('events');

  for (const legacyName of [SOURCE_EXTERNAL_ID_INDEX, 'events_sympla_expires_at_ttl']) {
    try {
      await col.dropIndex(legacyName);
    } catch {
      /* índice antigo inexistente */
    }
  }

  await col.createIndex(
    { source: 1, externalId: 1 },
    {
      unique: true,
      name: SOURCE_EXTERNAL_ID_INDEX,
      partialFilterExpression: { externalId: { $type: 'string' } },
    }
  );
  await col.createIndex({ location: '2dsphere' }, { name: 'events_location_2dsphere', sparse: true });
  await col.createIndex(
    { expiresAt: 1 },
    {
      name: EVENTS_EXPIRES_TTL_INDEX,
      expireAfterSeconds: EVENTS_EXPIRES_TTL_SECONDS,
      partialFilterExpression: { expiresAt: { $type: 'date' } },
    }
  );
  await col.createIndex(
    { citySlug: 1, updatedAt: -1 },
    { name: EVENTS_CITY_SLUG_UPDATED_AT_INDEX }
  );
}

type PreparedIngestDoc = {
  doc: Record<string, unknown>;
  unset: Record<string, ''>;
};

type CentralIngestionModule = {
  upsertEventWithEnrichment: (
    payload: Record<string, unknown>,
    options: {
      store: unknown;
      unset?: Record<string, ''>;
    }
  ) => Promise<{ action: 'insert' | 'merge' | 'merge_protected' | 'skip' }>;
  createMongoCollectionEventStore: (collection: unknown, deletedEvents: unknown) => unknown;
};

const CENTRAL_INGESTION_MODULE_URL = new URL(
  '../../server/dist/services/events/eventIngestionService.js',
  import.meta.url
);

async function loadCentralIngestion(): Promise<CentralIngestionModule> {
  let loaded: Record<string, unknown>;
  try {
    loaded = (await import(CENTRAL_INGESTION_MODULE_URL.href)) as Record<string, unknown>;
  } catch (err: unknown) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new Error(
      `Serviço central de eventos indisponível (${CENTRAL_INGESTION_MODULE_URL.href}). Rode o build do server. ${detail}`
    );
  }
  const mod = (
    typeof loaded.upsertEventWithEnrichment === 'function' ? loaded : loaded.default
  ) as CentralIngestionModule;
  if (!mod?.upsertEventWithEnrichment || !mod.createMongoCollectionEventStore) {
    throw new Error('eventIngestionService não exporta upsertEventWithEnrichment');
  }
  return mod;
}

async function persistPreparedEventsWithEnrichment(
  collection: Collection<Document>,
  deletedEvents: Collection<Document>,
  prepared: PreparedIngestDoc[]
): Promise<{ upserted: number; modified: number; matched: number; skipped: PreparedIngestDoc[] }> {
  const ingestion = await loadCentralIngestion();
  const store = ingestion.createMongoCollectionEventStore(collection, deletedEvents);
  const skipped: PreparedIngestDoc[] = [];
  let upserted = 0;
  let modified = 0;
  let matched = 0;
  for (const row of prepared) {
    const saved = await ingestion.upsertEventWithEnrichment(row.doc, {
      store,
      unset: row.unset,
    });
    if (saved.action === 'skip') skipped.push(row);
    else if (saved.action === 'insert') upserted += 1;
    else {
      matched += 1;
      modified += 1;
    }
  }
  return { upserted, modified, matched, skipped };
}

export async function upsertSymplaEventsToMongo(
  events: NormalizedSymplaEvent[],
  options?: string | SymplaMongoUpsertOptions
): Promise<SymplaMongoUpsertResult> {
  const { mongoUri, quarantined = [] } = normalizeUpsertOptions(options);
  const uri = (mongoUri ?? process.env.MONGODB_URI ?? '').trim();
  if (!uri) throw new Error('MONGODB_URI não configurada');

  const client = new MongoClient(uri, {
    serverSelectionTimeoutMS: 25_000,
  });

  try {
    await client.connect();
    const dbName = dbNameFromUri(uri);
    await ensureSymplaEventsIndexes(client, dbName);
    const col = client.db(dbName).collection('events');

    let upserted = 0;
    let modified = 0;
    let matched = 0;
    let savedPublished = 0;
    let savedPendingLocation = 0;
    let savedFilteredOut = 0;

    const prepared: PreparedIngestDoc[] = [];

    for (const event of events) {
      const enriched = await enrichSymplaEventGeo(event);
      const doc = symplaEventToEventsCollectionDoc(enriched);
      if (doc.status === 'published') savedPublished += 1;
      else if (String(doc.status) === 'pending_location') savedPendingLocation += 1;
      const mongoUpdate = symplaIngestMongoUpdate(doc as unknown as Record<string, unknown>);
      prepared.push({
        doc: doc as unknown as Record<string, unknown>,
        unset: { ...mongoUpdate.$unset, filterReason: '' },
      });
    }

    for (const { event, filterReason } of quarantined) {
      const doc = symplaEventToFilteredOutDoc(event, filterReason);
      savedFilteredOut += 1;
      const mongoUpdate = symplaIngestMongoUpdate(doc as unknown as Record<string, unknown>);
      prepared.push({
        doc: doc as unknown as Record<string, unknown>,
        unset: { ...mongoUpdate.$unset, location: '', coordinates: '' },
      });
    }

    if (prepared.length > 0) {
      const saved = await persistPreparedEventsWithEnrichment(
        col,
        client.db(dbName).collection('deleted_events'),
        prepared
      );
      for (const { doc } of saved.skipped) {
        const status = String(doc.status || '');
        if (status === 'published') savedPublished -= 1;
        else if (status === 'pending_location') savedPendingLocation -= 1;
        else if (status === 'filtered_out') savedFilteredOut -= 1;
      }
      upserted = saved.upserted;
      modified = saved.modified;
      matched = saved.matched;
    }

    return { upserted, modified, matched, savedPublished, savedPendingLocation, savedFilteredOut };
  } finally {
    await client.close();
  }
}