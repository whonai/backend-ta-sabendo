import { MongoClient } from 'mongodb';
import { formatYmdInBahia } from '../../utils/eventSchedule';
import {
  matchExistingEvent,
  type EventMatchReason,
} from '../events/eventIngestionMerge';

export type ClickFeiraBahiaListingDedupInput = {
  slugExternalId: string;
  title: string;
  startDate: Date;
  citySlug: string;
};

const CLOSED_OUT_EVENT_STATUSES = ['rejected', 'filtered_out'];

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

function bahiaDayBounds(ymd: string): { start: Date; end: Date } {
  const start = new Date(`${ymd}T00:00:00-03:00`);
  return { start, end: new Date(start.getTime() + 24 * 60 * 60 * 1000) };
}

const EVENT_CANDIDATE_PROJECTION = {
  id: 1,
  title: 1,
  startDate: 1,
  date: 1,
  citySlug: 1,
  city_slug: 1,
  municipalityName: 1,
  municipalityUf: 1,
  externalLink: 1,
  source: 1,
  externalId: 1,
  external_id: 1,
  linkedSources: 1,
  status: 1,
  venueName: 1,
  address: 1,
  timeTbd: 1,
} as const;

/**
 * Antes de abrir detalhe no Click Feira: pula cards de Salvador/outra BA se o
 * event-ingest já teria mesclado por data+cidade+título (Sympla, Ingresse, etc.).
 */
export async function findClickFeiraBahiaListingMongoDuplicates(
  items: ClickFeiraBahiaListingDedupInput[],
  options?: { mongoUri?: string; onWarning?: (message: string) => void }
): Promise<Set<string>> {
  const duplicates = new Set<string>();
  const uri = (options?.mongoUri ?? process.env.MONGODB_URI ?? '').trim();
  if (!uri || items.length === 0) return duplicates;

  const byBucket = new Map<string, ClickFeiraBahiaListingDedupInput[]>();
  for (const item of items) {
    const slug = item.slugExternalId.trim();
    const citySlug = item.citySlug.trim().toLowerCase();
    const ymd = formatYmdInBahia(item.startDate);
    if (!slug || !citySlug || !ymd) continue;
    const bucketKey = `${citySlug}|${ymd}`;
    const list = byBucket.get(bucketKey) ?? [];
    list.push(item);
    byBucket.set(bucketKey, list);
  }
  if (byBucket.size === 0) return duplicates;

  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 15_000 });
  try {
    await client.connect();
    const col = client.db(dbNameFromUri(uri)).collection('events');

    for (const [bucketKey, bucketItems] of byBucket) {
      const [citySlug, ymd] = bucketKey.split('|');
      if (!citySlug || !ymd) continue;
      const bounds = bahiaDayBounds(ymd);
      const rows = await col
        .find(
          {
            status: { $nin: CLOSED_OUT_EVENT_STATUSES },
            citySlug,
            $or: [
              { date: ymd },
              { startDate: { $gte: bounds.start, $lt: bounds.end } },
            ],
          },
          { projection: EVENT_CANDIDATE_PROJECTION }
        )
        .limit(500)
        .toArray();

      const candidates = rows as Record<string, unknown>[];
      for (const item of bucketItems) {
        const incoming: Record<string, unknown> = {
          title: item.title,
          startDate: item.startDate,
          citySlug: item.citySlug.trim().toLowerCase(),
        };
        const match = matchExistingEvent(incoming, candidates);
        if (match) {
          duplicates.add(item.slugExternalId.trim());
          logDedupSkip(item, match.reason);
        }
      }
    }

    return duplicates;
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    options?.onWarning?.(
      `[collect:clickfeira] dedup Salvador/BA (Mongo) falhou (${message}) — seguindo com detalhes`
    );
    return duplicates;
  } finally {
    await client.close().catch(() => undefined);
  }
}

function logDedupSkip(item: ClickFeiraBahiaListingDedupInput, reason: EventMatchReason): void {
  const ymd = formatYmdInBahia(item.startDate);
  console.log(
    `[collect:clickfeira] skipDuplicadoSalvador slug=${item.slugExternalId.trim()} city=${item.citySlug} date=${ymd} title="${item.title.trim()}" matchedBy=${reason}`
  );
}