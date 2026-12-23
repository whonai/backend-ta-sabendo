import { MongoClient, type Collection } from 'mongodb';
import type { SymplaListingRejectReason } from './symplaListingIngest.js';
import type { SymplaListingRejectCacheEntry } from './symplaListingRejectCache.js';
import { SYMPLA_LISTING_REJECT_CACHE_MS } from './symplaListingRejectCache.js';

/** Collection com TTL por documento (runners efêmeros do GitHub Actions). */
export const SYMPLA_REJECTED_CACHE_COLLECTION = 'sympla_rejected_cache';

/** @deprecated leitura legada — documento único por cidade */
const LEGACY_LISTING_REJECT_COLLECTION = 'symplaListingRejectCache';

export type SymplaRejectedCacheDoc = {
  externalId: string;
  citySlug: string;
  reason: SymplaListingRejectReason;
  expiresAt: Date;
};

let ttlIndexEnsured = false;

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

async function ensureRejectedCacheTtlIndex(
  col: Collection<SymplaRejectedCacheDoc>,
  onWarning?: (message: string) => void
): Promise<void> {
  if (ttlIndexEnsured) return;
  try {
    await col.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
    ttlIndexEnsured = true;
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    onWarning?.(
      `[Sympla Mongo] Índice TTL em ${SYMPLA_REJECTED_CACHE_COLLECTION} falhou (${message}) — segue sem TTL automático.`
    );
  }
}

function entryFromRejectedDoc(doc: SymplaRejectedCacheDoc): SymplaListingRejectCacheEntry {
  const expiresMs = doc.expiresAt instanceof Date ? doc.expiresAt.getTime() : Date.parse(String(doc.expiresAt));
  const rejectedMs = Number.isFinite(expiresMs)
    ? expiresMs - SYMPLA_LISTING_REJECT_CACHE_MS
    : Date.now();
  return {
    reason: doc.reason,
    rejectedAt: new Date(rejectedMs).toISOString(),
  };
}

type SymplaListingRejectMongoDoc = {
  citySlug: string;
  entries: Record<string, SymplaListingRejectCacheEntry>;
};

async function loadLegacyListingRejectEntries(
  col: Collection<SymplaListingRejectMongoDoc>,
  citySlug: string,
  nowMs: number,
  ttlMs: number
): Promise<Record<string, SymplaListingRejectCacheEntry>> {
  const row = (await col.findOne({ citySlug: citySlug.trim() })) as SymplaListingRejectMongoDoc | null;
  const cutoff = nowMs - ttlMs;
  const out: Record<string, SymplaListingRejectCacheEntry> = {};
  for (const [id, entry] of Object.entries(row?.entries ?? {})) {
    const t = Date.parse(entry.rejectedAt);
    if (!Number.isNaN(t) && t >= cutoff) out[id] = entry;
  }
  return out;
}

export async function loadSymplaListingRejectEntriesFromMongo(
  citySlug: string,
  options?: { mongoUri?: string; nowMs?: number; ttlMs?: number; onWarning?: (message: string) => void }
): Promise<Record<string, SymplaListingRejectCacheEntry>> {
  const uri = (options?.mongoUri ?? process.env.MONGODB_URI ?? '').trim();
  if (!uri) return {};

  const slug = citySlug.trim();
  const nowMs = options?.nowMs ?? Date.now();
  const ttlMs = options?.ttlMs ?? SYMPLA_LISTING_REJECT_CACHE_MS;
  const nowDate = new Date(nowMs);
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 15_000 });

  try {
    await client.connect();
    const db = client.db(dbNameFromUri(uri));
    const col = db.collection<SymplaRejectedCacheDoc>(SYMPLA_REJECTED_CACHE_COLLECTION);
    await ensureRejectedCacheTtlIndex(col, options?.onWarning);

    const docs = await col
      .find({ citySlug: slug, expiresAt: { $gt: nowDate } })
      .toArray();

    const out: Record<string, SymplaListingRejectCacheEntry> = {};
    for (const doc of docs) {
      if (!doc.externalId?.trim()) continue;
      out[doc.externalId.trim()] = entryFromRejectedDoc(doc);
    }

    if (Object.keys(out).length === 0) {
      const legacyCol = db.collection<SymplaListingRejectMongoDoc>(LEGACY_LISTING_REJECT_COLLECTION);
      const legacy = await loadLegacyListingRejectEntries(legacyCol, slug, nowMs, ttlMs);
      Object.assign(out, legacy);
    }

    return out;
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    options?.onWarning?.(
      `[Sympla Mongo] Leitura de ${SYMPLA_REJECTED_CACHE_COLLECTION} falhou (${message}) — usando apenas arquivo local.`
    );
    return {};
  } finally {
    await client.close().catch(() => undefined);
  }
}

export type FindRejectedSymplaIdsResult = {
  rejectedIds: Set<string>;
  reasonById: Map<string, SymplaListingRejectReason>;
};

export type FindRejectedSymplaIdsOptions = {
  mongoUri?: string;
  nowMs?: number;
  ttlMs?: number;
  onWarning?: (message: string) => void;
};

/**
 * IDs rejeitados na listagem (`out_of_date_window`, `wrong_city`, etc.) ainda válidos em `sympla_rejected_cache`.
 */
export async function findRecentlyRejectedSymplaExternalIds(
  externalIds: string[],
  citySlug: string,
  options?: FindRejectedSymplaIdsOptions
): Promise<FindRejectedSymplaIdsResult> {
  const uri = (options?.mongoUri ?? process.env.MONGODB_URI ?? '').trim();
  const unique = [...new Set(externalIds.map((id) => id.trim()).filter(Boolean))];
  const empty = { rejectedIds: new Set<string>(), reasonById: new Map<string, SymplaListingRejectReason>() };
  if (!uri || unique.length === 0) return empty;

  const slug = citySlug.trim();
  const nowMs = options?.nowMs ?? Date.now();
  const nowDate = new Date(nowMs);
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 15_000 });

  try {
    await client.connect();
    const col = client
      .db(dbNameFromUri(uri))
      .collection<SymplaRejectedCacheDoc>(SYMPLA_REJECTED_CACHE_COLLECTION);
    await ensureRejectedCacheTtlIndex(col, options?.onWarning);

    const docs = await col
      .find({
        citySlug: slug,
        externalId: { $in: unique },
        expiresAt: { $gt: nowDate },
      })
      .project({ externalId: 1, reason: 1 })
      .toArray();

    const rejectedIds = new Set<string>();
    const reasonById = new Map<string, SymplaListingRejectReason>();
    for (const doc of docs) {
      const id = doc.externalId?.trim();
      if (!id) continue;
      rejectedIds.add(id);
      reasonById.set(id, doc.reason);
    }
    return { rejectedIds, reasonById };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    options?.onWarning?.(
      `[Sympla Mongo] Consulta de rejeição recente falhou (${message}) — enfileirando normalmente.`
    );
    return empty;
  } finally {
    await client.close().catch(() => undefined);
  }
}

export async function persistSymplaListingRejectEntriesToMongo(
  citySlug: string,
  entries: Record<string, SymplaListingRejectCacheEntry>,
  options?: { mongoUri?: string; ttlMs?: number; onWarning?: (message: string) => void }
): Promise<void> {
  const uri = (options?.mongoUri ?? process.env.MONGODB_URI ?? '').trim();
  if (!uri) return;

  const slug = citySlug.trim();
  const ttlMs = options?.ttlMs ?? SYMPLA_LISTING_REJECT_CACHE_MS;
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 15_000 });

  try {
    await client.connect();
    const col = client
      .db(dbNameFromUri(uri))
      .collection<SymplaRejectedCacheDoc>(SYMPLA_REJECTED_CACHE_COLLECTION);
    await ensureRejectedCacheTtlIndex(col, options?.onWarning);

    const ops = Object.entries(entries).map(([externalId, entry]) => {
      const rejectedMs = Date.parse(entry.rejectedAt);
      const baseMs = Number.isNaN(rejectedMs) ? Date.now() : rejectedMs;
      const expiresAt = new Date(baseMs + ttlMs);
      return {
        updateOne: {
          filter: { externalId, citySlug: slug },
          update: {
            $set: {
              externalId,
              citySlug: slug,
              reason: entry.reason,
              expiresAt,
            },
          },
          upsert: true,
        },
      };
    });

    if (ops.length > 0) {
      await col.bulkWrite(ops, { ordered: false });
    }
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    options?.onWarning?.(
      `[Sympla Mongo] Gravação em ${SYMPLA_REJECTED_CACHE_COLLECTION} falhou (${message}) — arquivo local mantido.`
    );
  } finally {
    await client.close().catch(() => undefined);
  }
}