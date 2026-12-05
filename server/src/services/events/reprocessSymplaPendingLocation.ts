import { MongoClient, type Collection, type Document } from 'mongodb';
import { loadSymplaMotorPackage } from '../motor/symplaMotorEventTypes';

export type SymplaPendingLocationReprocessResult = {
  pendingFound: number;
  published: number;
  failed: number;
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

async function reprocessOnCollection(
  col: Collection<Document>,
  motor: Awaited<ReturnType<typeof loadSymplaMotorPackage>>
): Promise<SymplaPendingLocationReprocessResult> {
  const pending = await col.find({ source: 'sympla', status: 'pending_location' }).toArray();

  let published = 0;
  let failed = 0;

  for (const row of pending) {
    const externalId = String(row.externalId ?? row.external_id ?? '').trim();
    const citySlug = String(row.citySlug ?? row.city_slug ?? 'feira-de-santana-ba').trim();

    if (!externalId) {
      failed += 1;
      continue;
    }

    const normalized = {
      external_id: externalId,
      source: 'sympla' as const,
      title: String(row.title ?? 'Evento Sympla'),
      start_date:
        row.startDate instanceof Date
          ? row.startDate.toISOString()
          : String(row.startDate ?? row.start_date ?? new Date().toISOString()),
      end_date: null,
      venue_name:
        typeof row.venueName === 'string'
          ? row.venueName
          : typeof row.venue_name === 'string'
            ? row.venue_name
            : null,
      address: typeof row.address === 'string' ? row.address : null,
      latitude: null,
      longitude: null,
      coordinates: null,
      image_url: typeof row.imageUrl === 'string' ? row.imageUrl : null,
      is_free: Boolean(row.isFree ?? row.is_free),
      is_online: false,
      sympla_category: null,
      app_category: (row.category as string) || 'shows',
      ticket_url: String(row.externalLink ?? row.ticket_url ?? ''),
      scraped_at: new Date().toISOString(),
      city_slug: citySlug,
    };

    try {
      const enriched = await motor.enrichSymplaEventGeo(normalized as Parameters<typeof motor.enrichSymplaEventGeo>[0]);
      const doc = motor.symplaEventToEventsCollectionDoc(enriched);

      if (doc.status !== 'published') {
        failed += 1;
        continue;
      }

      const { id: _id, createdAt: _createdAt, ...setFields } = doc;
      await col.updateOne(
        { source: 'sympla', externalId },
        {
          $set: setFields as Document,
          $unset: { filterReason: '' },
        }
      );
      published += 1;
    } catch {
      failed += 1;
    }
  }

  return { pendingFound: pending.length, published, failed };
}

/** Re-geocodifica Sympla em `pending_location` (cascata + centro da cidade). */
export async function reprocessSymplaPendingLocation(): Promise<SymplaPendingLocationReprocessResult> {
  const uri = (process.env.MONGODB_URI || '').trim();
  if (!uri) {
    throw new Error('MONGODB_URI não configurado');
  }

  const motor = await loadSymplaMotorPackage();
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 25_000 });

  await client.connect();
  try {
    const col = client.db(dbNameFromUri(uri)).collection('events');
    return await reprocessOnCollection(col, motor);
  } finally {
    await client.close();
  }
}