import { MongoClient } from 'mongodb';

export type TicketmakerMongoSnapshot = {
  externalId: string;
  contentHash?: string;
  updatedAtMs: number | null;
  hasArtists: boolean;
};

function mongoDocHasArtists(doc: Record<string, unknown>): boolean {
  const artists = doc.artists;
  if (!Array.isArray(artists) || artists.length === 0) return false;
  return artists.some((entry) => typeof entry === 'string' && entry.trim().length > 0);
}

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

function updatedAtMs(raw: unknown): number | null {
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) return raw.getTime();
  if (typeof raw === 'string' && raw.trim()) {
    const t = Date.parse(raw);
    return Number.isNaN(t) ? null : t;
  }
  return null;
}

export async function findTicketmakerMongoSnapshots(
  externalIds: string[],
  options?: { mongoUri?: string; onWarning?: (message: string) => void }
): Promise<Map<string, TicketmakerMongoSnapshot>> {
  const uri = (options?.mongoUri ?? process.env.MONGODB_URI ?? '').trim();
  const unique = [...new Set(externalIds.map((id) => id.trim()).filter(Boolean))];
  const out = new Map<string, TicketmakerMongoSnapshot>();
  if (!uri || unique.length === 0) return out;

  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 15_000 });
  try {
    await client.connect();
    const col = client.db(dbNameFromUri(uri)).collection('events');
    const rows = await col
      .find(
        { source: 'ticketmaker', externalId: { $in: unique } },
        { projection: { externalId: 1, updatedAt: 1, ticketmakerContentHash: 1, artists: 1 } }
      )
      .toArray();

    for (const row of rows) {
      const doc = row as Record<string, unknown>;
      const externalId = String(doc.externalId || '').trim();
      if (!externalId) continue;
      out.set(externalId, {
        externalId,
        contentHash:
          typeof doc.ticketmakerContentHash === 'string'
            ? doc.ticketmakerContentHash
            : undefined,
        updatedAtMs: updatedAtMs(doc.updatedAt),
        hasArtists: mongoDocHasArtists(doc),
      });
    }
    return out;
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    options?.onWarning?.(
      `[collect:ticketmaker] consulta Mongo fresh-skip falhou (${message}) — reprocessando detalhes`
    );
    return out;
  } finally {
    await client.close().catch(() => undefined);
  }
}