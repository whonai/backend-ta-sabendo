import { MongoClient } from 'mongodb';
import { legacyUnsetPayload } from '../../utils/eventsIngestSchedule';
import {
  createMongoCollectionEventStore,
  upsertEventWithEnrichment,
} from '../events/eventIngestionService';
import { DELETED_EVENTS_COLLECTION } from '../../models/deletedEvent';
import { attachResolvedArtistsToEventDraft } from '../events/attachResolvedArtistsToEventDraft';
import type { SymplaMotorNormalizedEvent, SymplaMotorPackage } from './symplaMotorEventTypes';

export type SymplaEnrichmentUpsertResult = {
  upserted: number;
  modified: number;
  matched: number;
  savedPublished: number;
  savedPendingLocation: number;
  savedFilteredOut: number;
};

type SymplaMotorWithIndexes = SymplaMotorPackage & {
  ensureSymplaEventsIndexes?: (client: MongoClient, dbName: string) => Promise<void>;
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

export async function persistSymplaEventsWithEnrichment(params: {
  motor: SymplaMotorPackage;
  events: SymplaMotorNormalizedEvent[];
  quarantined?: Array<{ event: SymplaMotorNormalizedEvent; filterReason: string }>;
  mongoUri?: string;
}): Promise<SymplaEnrichmentUpsertResult> {
  const uri = (params.mongoUri ?? process.env.MONGODB_URI ?? '').trim();
  if (!uri) throw new Error('MONGODB_URI não configurada');

  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 25_000 });
  const result: SymplaEnrichmentUpsertResult = {
    upserted: 0,
    modified: 0,
    matched: 0,
    savedPublished: 0,
    savedPendingLocation: 0,
    savedFilteredOut: 0,
  };

  try {
    await client.connect();
    const dbName = dbNameFromUri(uri);
    const motor = params.motor as SymplaMotorWithIndexes;
    if (motor.ensureSymplaEventsIndexes) {
      await motor.ensureSymplaEventsIndexes(client, dbName);
    }
    const store = createMongoCollectionEventStore(
      client.db(dbName).collection('events') as unknown as Parameters<
        typeof createMongoCollectionEventStore
      >[0],
      client
        .db(dbName)
        .collection(DELETED_EVENTS_COLLECTION) as unknown as Parameters<
        typeof createMongoCollectionEventStore
      >[1]
    );
    const unsetBase = { ...legacyUnsetPayload(), filterReason: '' as const };

    for (const event of params.events) {
      const enriched = await motor.enrichSymplaEventGeo(event);
      const doc = motor.symplaEventToEventsCollectionDoc(enriched) as Record<string, unknown>;
      await attachResolvedArtistsToEventDraft(doc, {
        symplaAppCategory: enriched.app_category ?? null,
        rawArtists: doc.artists,
        rawArtistsOnly: true,
      });
      const saved = await upsertEventWithEnrichment(doc, { store, unset: unsetBase });
      if (saved.action === 'skip') continue;
      if (doc.status === 'published') result.savedPublished += 1;
      else if (String(doc.status) === 'pending_location') result.savedPendingLocation += 1;
      countSaved(result, saved.action);
    }

    for (const { event, filterReason } of params.quarantined ?? []) {
      const doc = {
        ...(motor.symplaEventToEventsCollectionDoc(event) as Record<string, unknown>),
      };
      await attachResolvedArtistsToEventDraft(doc, {
        symplaAppCategory: event.app_category ?? null,
        rawArtists: doc.artists,
        rawArtistsOnly: true,
      });
      doc.status = 'filtered_out';
      doc.filterReason = filterReason;
      delete doc.location;
      delete doc.coordinates;
      delete doc.geoPrecision;
      const saved = await upsertEventWithEnrichment(doc, {
        store,
        unset: { ...unsetBase, location: '', coordinates: '' },
      });
      if (saved.action === 'skip') continue;
      result.savedFilteredOut += 1;
      countSaved(result, saved.action);
    }

    return result;
  } finally {
    await client.close().catch(() => undefined);
  }
}

function countSaved(
  result: SymplaEnrichmentUpsertResult,
  action: 'insert' | 'merge' | 'merge_protected'
): void {
  if (action === 'insert') result.upserted += 1;
  else {
    result.matched += 1;
    result.modified += 1;
  }
}
