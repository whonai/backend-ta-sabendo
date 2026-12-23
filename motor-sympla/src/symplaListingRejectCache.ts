import fs from 'node:fs/promises';
import path from 'node:path';
import type { SymplaListingRejectReason } from './symplaListingIngest.js';
import { symplaListingRejectBlocksEventUrl } from './symplaListingIngest.js';
import {
  loadSymplaListingRejectEntriesFromMongo,
  persistSymplaListingRejectEntriesToMongo,
} from './symplaListingRejectCacheMongo.js';

export const SYMPLA_LISTING_REJECT_CACHE_MS = 24 * 60 * 60 * 1000;

export type SymplaListingRejectCacheEntry = {
  reason: SymplaListingRejectReason;
  rejectedAt: string;
};

export type SymplaListingRejectCacheFile = {
  citySlug: string;
  entries: Record<string, SymplaListingRejectCacheEntry>;
};

function cacheFilePath(outputDir: string, citySlug: string): string {
  const safe = citySlug.trim().replace(/[^a-z0-9-]+/gi, '_');
  return path.join(outputDir, '.sympla-listing-reject-cache', `${safe}.json`);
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

/** Une entradas por `external_id`, ficando com a mais recente (`rejectedAt`). */
export function mergeSymplaListingRejectCacheEntries(
  ...parts: Array<Record<string, SymplaListingRejectCacheEntry>>
): Record<string, SymplaListingRejectCacheEntry> {
  const out: Record<string, SymplaListingRejectCacheEntry> = {};
  for (const part of parts) {
    for (const [id, entry] of Object.entries(part)) {
      const prev = out[id];
      if (!prev) {
        out[id] = entry;
        continue;
      }
      const prevMs = Date.parse(prev.rejectedAt);
      const nextMs = Date.parse(entry.rejectedAt);
      if (Number.isNaN(prevMs) || (!Number.isNaN(nextMs) && nextMs >= prevMs)) {
        out[id] = entry;
      }
    }
  }
  return out;
}

async function readPrunedRejectCacheEntriesAsync(
  citySlug: string,
  outputDir: string,
  nowMs: number,
  ttlMs: number
): Promise<Record<string, SymplaListingRejectCacheEntry>> {
  const filePath = cacheFilePath(outputDir, citySlug);
  let raw: string;
  try {
    raw = await fs.readFile(filePath, 'utf8');
  } catch {
    return {};
  }
  try {
    const parsed = JSON.parse(raw) as SymplaListingRejectCacheFile;
    return pruneExpired(parsed.entries ?? {}, nowMs, ttlMs);
  } catch {
    return {};
  }
}

export type SymplaListingRejectCacheState = {
  blockedIds: Set<string>;
  reasonById: Map<string, SymplaListingRejectReason>;
};

/** Carrega rejeições persistidas (incl. `event_page_extraction_failed`) ainda válidas no TTL. */
export async function loadSymplaListingRejectCacheState(
  citySlug: string,
  outputDir: string,
  options?: {
    nowMs?: number;
    ttlMs?: number;
    mongoUri?: string;
    onWarning?: (message: string) => void;
  }
): Promise<SymplaListingRejectCacheState> {
  const nowMs = options?.nowMs ?? Date.now();
  const ttlMs = options?.ttlMs ?? SYMPLA_LISTING_REJECT_CACHE_MS;
  const fromFile = await readPrunedRejectCacheEntriesAsync(citySlug, outputDir, nowMs, ttlMs);
  const fromMongo = await loadSymplaListingRejectEntriesFromMongo(citySlug, {
    nowMs,
    ttlMs,
    mongoUri: options?.mongoUri,
    onWarning: options?.onWarning,
  });
  const entries = mergeSymplaListingRejectCacheEntries(fromFile, fromMongo);
  const blockedIds = new Set<string>();
  const reasonById = new Map<string, SymplaListingRejectReason>();
  for (const [id, entry] of Object.entries(entries)) {
    if (!symplaListingRejectBlocksEventUrl(entry.reason)) continue;
    blockedIds.add(id);
    reasonById.set(id, entry.reason);
  }
  return { blockedIds, reasonById };
}

/** Carrega IDs rejeitados na listagem (fora da janela / cidade) ainda válidos no TTL. */
export async function loadSymplaListingRejectCache(
  citySlug: string,
  outputDir: string,
  options?: { nowMs?: number; ttlMs?: number }
): Promise<Set<string>> {
  const state = await loadSymplaListingRejectCacheState(citySlug, outputDir, options);
  return state.blockedIds;
}

export async function persistSymplaListingRejectCache(
  citySlug: string,
  outputDir: string,
  rejectedIds: ReadonlySet<string>,
  reasonById: ReadonlyMap<string, SymplaListingRejectReason>,
  rejectedAtIso: string,
  options?: {
    nowMs?: number;
    ttlMs?: number;
    mongoUri?: string;
    onWarning?: (message: string) => void;
  }
): Promise<void> {
  const nowMs = options?.nowMs ?? Date.now();
  const ttlMs = options?.ttlMs ?? SYMPLA_LISTING_REJECT_CACHE_MS;
  const filePath = cacheFilePath(outputDir, citySlug);
  const dir = path.dirname(filePath);

  const fromFile = await readPrunedRejectCacheEntriesAsync(citySlug, outputDir, nowMs, ttlMs);
  const fromMongo = await loadSymplaListingRejectEntriesFromMongo(citySlug, {
    nowMs,
    ttlMs,
    mongoUri: options?.mongoUri,
    onWarning: options?.onWarning,
  });
  let existing = mergeSymplaListingRejectCacheEntries(fromFile, fromMongo);

  for (const id of rejectedIds) {
    const reason = reasonById.get(id);
    if (!reason || !symplaListingRejectBlocksEventUrl(reason)) continue;
    existing[id] = { reason, rejectedAt: rejectedAtIso };
  }

  const pruned = pruneExpired(existing, nowMs, ttlMs);

  const payload: SymplaListingRejectCacheFile = {
    citySlug,
    entries: pruned,
  };

  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(filePath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  await persistSymplaListingRejectEntriesToMongo(citySlug, pruned, {
    mongoUri: options?.mongoUri,
    onWarning: options?.onWarning,
  });
}