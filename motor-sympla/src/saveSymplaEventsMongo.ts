import { MongoClient, type Document } from 'mongodb';
import type { NormalizedSymplaEvent } from './types.js';

export type SymplaMongoUpsertResult = {
  upserted: number;
  modified: number;
  matched: number;
};

function dbNameFromUri(uri: string): string {
  const fromEnv = process.env.MONGODB_DB?.trim();
  if (fromEnv) return fromEnv;
  try {
    const path = new URL(uri.replace('mongodb+srv://', 'https://').replace('mongodb://', 'https://')).pathname;
    const name = path.replace(/^\//, '').split('?')[0];
    if (name) return name;
  } catch {
    /* ignore */
  }
  return 'ta_rolando';
}

const EVENTS_EXPIRES_TTL_INDEX = 'events_sympla_expires_at_ttl';
const EVENTS_EXPIRES_TTL_SECONDS = 86_400;

/** Momento em que o evento deixa de ser relevante: fim do evento ou início + 12h. */
export function computeSymplaEventExpiresAt(event: NormalizedSymplaEvent): Date {
  if (event.end_date) {
    const end = new Date(event.end_date);
    if (!Number.isNaN(end.getTime())) return end;
  }
  const start = new Date(event.start_date);
  if (!Number.isNaN(start.getTime())) {
    return new Date(start.getTime() + 12 * 60 * 60 * 1000);
  }
  return new Date(Date.now() + EVENTS_EXPIRES_TTL_SECONDS * 1000);
}

function isoToAppSchedule(iso: string): { date: string; startTime: string; endTime?: string } {
  const start = new Date(iso);
  if (Number.isNaN(start.getTime())) return { date: iso.slice(0, 10), startTime: '00:00' };
  const date = iso.slice(0, 10);
  const pad = (n: number) => String(n).padStart(2, '0');
  const startTime = `${pad(start.getHours())}:${pad(start.getMinutes())}`;
  return { date, startTime };
}

export function symplaEventToEventsCollectionDoc(event: NormalizedSymplaEvent): Document {
  const { date, startTime } = isoToAppSchedule(event.start_date);
  let endTime: string | undefined;
  if (event.end_date) {
    endTime = isoToAppSchedule(event.end_date).startTime;
  }

  const lat = event.latitude;
  const lng = event.longitude;
  const hasGeo = lat != null && lng != null && Number.isFinite(lat) && Number.isFinite(lng);

  const now = event.scraped_at;
  const appId = `sympla-${event.external_id}`;
  const expires_at = computeSymplaEventExpiresAt(event);

  return {
    id: appId,
    external_id: event.external_id,
    source: 'sympla',
    origin: 'sympla_motor',
    title: event.title,
    sympla_category: event.sympla_category,
    category: event.app_category,
    app_category: event.app_category,
    venueName: event.venue_name,
    address: event.address,
    coordinates: hasGeo ? { lat, lng } : undefined,
    ...(hasGeo
      ? {
          location: {
            type: 'Point',
            coordinates: [lng, lat],
          },
        }
      : {}),
    date,
    startTime,
    ...(endTime ? { endTime } : {}),
    start_date: event.start_date,
    end_date: event.end_date,
    imageUrl: event.image_url,
    externalLink: event.ticket_url,
    ticket_url: event.ticket_url,
    is_free: event.is_free,
    price: event.is_free ? 'Grátis' : undefined,
    city_slug: event.city_slug,
    scraped_at: event.scraped_at,
    is_online: event.is_online,
    status: 'unconfirmed',
    createdAt: now,
    updatedAt: now,
    expires_at,
  };
}

const SOURCE_EXTERNAL_ID_INDEX = 'events_source_external_id_unique';

export async function ensureSymplaEventsIndexes(client: MongoClient, dbName: string): Promise<void> {
  const col = client.db(dbName).collection('events');

  try {
    await col.dropIndex(SOURCE_EXTERNAL_ID_INDEX);
  } catch {
    /* índice antigo inexistente ou nome diferente — segue */
  }

  await col.createIndex(
    { source: 1, external_id: 1 },
    {
      unique: true,
      name: SOURCE_EXTERNAL_ID_INDEX,
      partialFilterExpression: { external_id: { $type: 'string' } },
    }
  );
  await col.createIndex({ location: '2dsphere' }, { name: 'events_location_2dsphere', sparse: true });
  await col.createIndex(
    { expires_at: 1 },
    {
      name: EVENTS_EXPIRES_TTL_INDEX,
      expireAfterSeconds: EVENTS_EXPIRES_TTL_SECONDS,
      partialFilterExpression: { source: 'sympla', expires_at: { $type: 'date' } },
    }
  );
}

export async function upsertSymplaEventsToMongo(
  events: NormalizedSymplaEvent[],
  mongoUri?: string
): Promise<SymplaMongoUpsertResult> {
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

    for (const event of events) {
      const doc = symplaEventToEventsCollectionDoc(event);
      const insertOnly = {
        id: doc.id,
        createdAt: doc.createdAt,
      };
      const { id: _id, createdAt: _createdAt, ...setFields } = doc;
      const result = await col.updateOne(
        { source: 'sympla', external_id: event.external_id },
        {
          $set: setFields,
          $setOnInsert: insertOnly,
        },
        { upsert: true }
      );
      upserted += result.upsertedCount ?? 0;
      modified += result.modifiedCount ?? 0;
      matched += result.matchedCount ?? 0;
    }

    return { upserted, modified, matched };
  } finally {
    await client.close();
  }
}