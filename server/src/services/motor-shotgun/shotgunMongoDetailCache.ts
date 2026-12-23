import { resolveOfficialCitySlugFromDistrictSlug } from '@ta-rolando/motor-sympla';
import { MongoClient } from 'mongodb';
import { SHOTGUN_SOURCE } from './shotgunConstants';
import type { ShotgunListingCard } from './types';

export type ShotgunMongoDetailCacheHit = {
  externalId: string;
  complete: boolean;
};

const LOCAL_A_CONFIRMAR = /^local a confirmar$/i;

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

function hasNonEmptyString(value: unknown): boolean {
  return typeof value === 'string' && value.trim().length > 0;
}

function hasStartDate(value: unknown): boolean {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return true;
  if (typeof value === 'string' && value.trim()) {
    return !Number.isNaN(Date.parse(value));
  }
  return false;
}

function hasVenueOrAddress(doc: Record<string, unknown>): boolean {
  const venue = String(doc.venueName || '').trim();
  if (venue && !LOCAL_A_CONFIRMAR.test(venue)) return true;
  return hasNonEmptyString(doc.address);
}

function hasArtists(doc: Record<string, unknown>): boolean {
  const artists = doc.artists;
  if (!Array.isArray(artists) || artists.length === 0) return false;
  return artists.some((entry) => typeof entry === 'string' && entry.trim().length > 0);
}

function hasLegacyTouristDistrictCitySlug(doc: Record<string, unknown>): boolean {
  const citySlug = String(doc.citySlug || '').trim().toLowerCase();
  if (!citySlug) return false;
  return resolveOfficialCitySlugFromDistrictSlug(citySlug) !== citySlug;
}

export function isShotgunEventDocComplete(doc: Record<string, unknown>): boolean {
  if (hasLegacyTouristDistrictCitySlug(doc)) return false;
  if (!hasStartDate(doc.startDate)) return false;
  if (!hasVenueOrAddress(doc)) return false;
  if (!hasNonEmptyString(doc.imageUrl)) return false;
  if (!hasNonEmptyString(doc.description)) return false;
  if (!hasArtists(doc)) return false;
  return true;
}

function indexRow(
  out: Map<string, ShotgunMongoDetailCacheHit>,
  key: string,
  row: Record<string, unknown>
): void {
  const normalizedKey = key.trim();
  if (!normalizedKey) return;
  const externalId = String(row.externalId || '').trim();
  if (!externalId) return;
  const complete = isShotgunEventDocComplete(row);
  const existing = out.get(normalizedKey);
  if (!existing || (!existing.complete && complete)) {
    out.set(normalizedKey, { externalId, complete });
  }
}

export function resolveShotgunListingDetailCacheHit(
  card: ShotgunListingCard,
  cache: Map<string, ShotgunMongoDetailCacheHit>
): ShotgunMongoDetailCacheHit | undefined {
  const byId = cache.get(card.externalId.trim().toLowerCase());
  if (byId?.complete) return byId;
  const bySlug = cache.get(card.eventSlug.trim().toLowerCase());
  if (bySlug?.complete) return bySlug;
  const byUrl = cache.get(card.sourceUrl.trim());
  if (byUrl?.complete) return byUrl;
  return byId ?? bySlug ?? byUrl;
}

export async function findShotgunMongoDetailCacheForListing(
  cards: ShotgunListingCard[],
  options?: { mongoUri?: string; onWarning?: (message: string) => void }
): Promise<Map<string, ShotgunMongoDetailCacheHit>> {
  const uri = (options?.mongoUri ?? process.env.MONGODB_URI ?? '').trim();
  const out = new Map<string, ShotgunMongoDetailCacheHit>();
  if (!uri || cards.length === 0) return out;

  const externalIds = [
    ...new Set(
      cards
        .flatMap((c) => [c.externalId.trim().toLowerCase(), c.eventSlug.trim().toLowerCase()])
        .filter(Boolean)
    ),
  ];
  const sourceUrls = [...new Set(cards.map((c) => c.sourceUrl.trim()).filter(Boolean))];
  const orClauses: Record<string, unknown>[] = [];
  if (externalIds.length > 0) {
    orClauses.push({ externalId: { $in: externalIds } });
  }
  if (sourceUrls.length > 0) {
    orClauses.push({ externalLink: { $in: sourceUrls } });
  }
  if (orClauses.length === 0) return out;

  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 15_000 });
  try {
    await client.connect();
    const col = client.db(dbNameFromUri(uri)).collection('events');
    const rows = await col
      .find(
        { source: SHOTGUN_SOURCE, $or: orClauses },
        {
          projection: {
            externalId: 1,
            externalLink: 1,
            startDate: 1,
            venueName: 1,
            address: 1,
            imageUrl: 1,
            description: 1,
            artists: 1,
            citySlug: 1,
          },
        }
      )
      .toArray();

    for (const row of rows) {
      const doc = row as Record<string, unknown>;
      indexRow(out, String(doc.externalId || ''), doc);
      indexRow(out, String(doc.externalLink || ''), doc);
    }
    return out;
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    options?.onWarning?.(
      `[collect:shotgun] consulta Mongo detail-cache falhou (${message}) — reprocessando detalhes`
    );
    return out;
  } finally {
    await client.close().catch(() => undefined);
  }
}

export async function touchShotgunMongoLastSeen(
  externalIds: string[],
  options?: { mongoUri?: string; nowIso?: string }
): Promise<{ modified: number }> {
  const uri = (options?.mongoUri ?? process.env.MONGODB_URI ?? '').trim();
  const unique = [...new Set(externalIds.map((id) => id.trim()).filter(Boolean))];
  if (!uri || unique.length === 0) return { modified: 0 };

  const nowIso = options?.nowIso ?? new Date().toISOString();
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 15_000 });
  try {
    await client.connect();
    const col = client.db(dbNameFromUri(uri)).collection('events');
    const result = await col.updateMany(
      { source: SHOTGUN_SOURCE, externalId: { $in: unique } },
      { $set: { lastSeenAt: nowIso, updatedAt: nowIso } }
    );
    return { modified: result.modifiedCount ?? 0 };
  } finally {
    await client.close().catch(() => undefined);
  }
}