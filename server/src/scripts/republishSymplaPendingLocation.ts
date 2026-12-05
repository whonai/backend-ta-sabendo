/**
 * Re-geocodifica eventos Sympla em `pending_location` e publica (cascade + centro da cidade).
 *
 * Uso: npm run migrate:sympla-pending-location
 */
import 'dotenv/config';
import { MongoClient, type Document } from 'mongodb';
import { loadSymplaMotorPackage } from '../services/motor/symplaMotorEventTypes';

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

async function main(): Promise<void> {
  const uri = (process.env.MONGODB_URI || '').trim();
  if (!uri) {
    console.error('Defina MONGODB_URI');
    process.exit(1);
  }

  const motor = await loadSymplaMotorPackage();
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 25_000 });

  await client.connect();
  const col = client.db(dbNameFromUri(uri)).collection('events');

  const pending = await col
    .find({ source: 'sympla', status: 'pending_location' })
    .toArray();

  console.log(`[migrate:sympla-geo] ${pending.length} evento(s) pending_location`);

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
      const enriched = await motor.enrichSymplaEventGeo(normalized);
      const doc = motor.symplaEventToEventsCollectionDoc(enriched);
      if (doc.status !== 'published') {
        failed += 1;
        console.warn(`[migrate:sympla-geo] ainda sem geo: ${externalId}`);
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
    } catch (err) {
      failed += 1;
      console.warn(`[migrate:sympla-geo] erro ${externalId}:`, err);
    }
  }

  await client.close();
  console.log(`[migrate:sympla-geo] published=${published} failed=${failed}`);
  process.exit(failed > 0 && published === 0 ? 1 : 0);
}

void main();