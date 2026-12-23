import { MongoClient } from 'mongodb';
import type { SymplaListingRejectCacheEntry } from './symplaListingRejectCache.js';
import { SYMPLA_LISTING_REJECT_CACHE_MS } from './symplaListingRejectCache.js';

export const SYMPLA_LISTING_REJECT_MONGO_COLLECTION = 'symplaListingRejectCache';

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

function pruneExpired(
  entries: Record<string, SymplaListingRejectCacheEntry>,
  nowMs: number,
  ttlMs: number
): Record<string, SymplaListingRejectCacheEntry> {
  const cutoff = nowMs - ttlMs;
  const out: Record<string, SymplaListingRejectCacheEntry> = {};
  for (const [id, entry] of Object.entries(entries)) {
    const t = Date.parse(entry.rejectedAt);
    if (!Number.isNaN(t) && t >= cutoff) out[id] = entry;
  }
  return out;
}

export type SymplaListingRejectMongoDoc = {
  citySlug: string;
  entries: Record<string, SymplaListingRejectCacheEntry>;
  updatedAt: string;
};

export async function loadSymplaListingRejectEntriesFromMongo(
  citySlug: string,
  options?: { mongoUri?: string; nowMs?: number; ttlMs?: number; onWarning?: (message: string) => void }
): Promise<Record<string, SymplaListingRejectCacheEntry>> {
  const uri = (options?.mongoUri ?? process.env.MONGODB_URI ?? '').trim();
  if (!uri) return {};

  const nowMs = options?.nowMs ?? Date.now();
  const ttlMs = options?.ttlMs ?? SYMPLA_LISTING_REJECT_CACHE_MS;
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 15_000 });

  try {
    await client.connect();
    const col = client.db(dbNameFromUri(uri)).collection<SymplaListingRejectMongoDoc>(
      SYMPLA_LISTING_REJECT_MONGO_COLLECTION
    );
    const row = await col.findOne({ citySlug: citySlug.trim() });
    return pruneExpired(row?.entries ?? {}, nowMs, ttlMs);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    options?.onWarning?.(
      `[Sympla Mongo] Leitura do cache de rejeição da listagem falhou (${message}) — usando apenas arquivo local.`
    );
    return {};
  } finally {
    await client.close().catch(() => undefined);
  }
}

export async function persistSymplaListingRejectEntriesToMongo(
  citySlug: string,
  entries: Record<string, SymplaListingRejectCacheEntry>,
  options?: { mongoUri?: string; onWarning?: (message: string) => void }
): Promise<void> {
  const uri = (options?.mongoUri ?? process.env.MONGODB_URI ?? '').trim();
  if (!uri) return;

  const slug = citySlug.trim();
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 15_000 });
  const updatedAt = new Date().toISOString();

  try {
    await client.connect();
    const col = client.db(dbNameFromUri(uri)).collection<SymplaListingRejectMongoDoc>(
      SYMPLA_LISTING_REJECT_MONGO_COLLECTION
    );
    await col.updateOne(
      { citySlug: slug },
      {
        $set: {
          citySlug: slug,
          entries,
          updatedAt,
        },
      },
      { upsert: true }
    );
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    options?.onWarning?.(
      `[Sympla Mongo] Gravação do cache de rejeição da listagem falhou (${message}) — arquivo local mantido.`
    );
  } finally {
    await client.close().catch(() => undefined);
  }
}