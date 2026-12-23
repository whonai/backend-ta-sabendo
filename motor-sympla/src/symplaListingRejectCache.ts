import fs from 'node:fs/promises';
import path from 'node:path';
import type { SymplaListingRejectReason } from './symplaListingIngest.js';
import { symplaListingRejectBlocksEventUrl } from './symplaListingIngest.js';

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

/** Carrega IDs rejeitados na listagem (fora da janela / cidade) ainda válidos no TTL. */
export async function loadSymplaListingRejectCache(
  citySlug: string,
  outputDir: string,
  options?: { nowMs?: number; ttlMs?: number }
): Promise<Set<string>> {
  const nowMs = options?.nowMs ?? Date.now();
  const ttlMs = options?.ttlMs ?? SYMPLA_LISTING_REJECT_CACHE_MS;
  const filePath = cacheFilePath(outputDir, citySlug);
  let raw: string;
  try {
    raw = await fs.readFile(filePath, 'utf8');
  } catch {
    return new Set();
  }
  try {
    const parsed = JSON.parse(raw) as SymplaListingRejectCacheFile;
    const entries = pruneExpired(parsed.entries ?? {}, nowMs, ttlMs);
    return new Set(Object.keys(entries));
  } catch {
    return new Set();
  }
}

export async function persistSymplaListingRejectCache(
  citySlug: string,
  outputDir: string,
  rejectedIds: ReadonlySet<string>,
  reasonById: ReadonlyMap<string, SymplaListingRejectReason>,
  rejectedAtIso: string,
  options?: { nowMs?: number; ttlMs?: number }
): Promise<void> {
  const nowMs = options?.nowMs ?? Date.now();
  const ttlMs = options?.ttlMs ?? SYMPLA_LISTING_REJECT_CACHE_MS;
  const filePath = cacheFilePath(outputDir, citySlug);
  const dir = path.dirname(filePath);

  let existing: Record<string, SymplaListingRejectCacheEntry> = {};
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    const parsed = JSON.parse(raw) as SymplaListingRejectCacheFile;
    existing = pruneExpired(parsed.entries ?? {}, nowMs, ttlMs);
  } catch {
    /* novo arquivo */
  }

  for (const id of rejectedIds) {
    const reason = reasonById.get(id);
    if (!reason || !symplaListingRejectBlocksEventUrl(reason)) continue;
    existing[id] = { reason, rejectedAt: rejectedAtIso };
  }

  const payload: SymplaListingRejectCacheFile = {
    citySlug,
    entries: pruneExpired(existing, nowMs, ttlMs),
  };

  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(filePath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
}