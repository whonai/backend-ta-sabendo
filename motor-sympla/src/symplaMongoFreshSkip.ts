import { MongoClient } from 'mongodb';
import { symplaIgnoreCache } from './symplaIgnoreCache.js';

export const SYMPPLA_MONGO_FRESH_WINDOW_MS = 24 * 60 * 60 * 1000;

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

/** Converte `updatedAt` do documento (ISO string ou Date) para epoch ms. */
function symplaMongoDocHasArtists(doc: Record<string, unknown>): boolean {
  const artists = doc.artists;
  if (!Array.isArray(artists) || artists.length === 0) return false;
  return artists.some((entry) => typeof entry === 'string' && entry.trim().length > 0);
}

export function symplaEventUpdatedAtMs(raw: unknown): number | null {
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    return raw.getTime();
  }
  if (typeof raw === 'string' && raw.trim()) {
    const t = Date.parse(raw);
    return Number.isNaN(t) ? null : t;
  }
  return null;
}

export type FindFreshSymplaIdsOptions = {
  mongoUri?: string;
  freshWithinMs?: number;
  nowMs?: number;
  env?: NodeJS.ProcessEnv;
};

/**
 * IDs Sympla já presentes em `events` com `updatedAt` dentro da janela (padrão 24h).
 * Sem `MONGODB_URI`: retorna set vazio (coleta normal).
 * Falha de conexão: log opcional via `onWarning` e retorna vazio (fallback seguro).
 */
export async function findRecentlyUpdatedSymplaExternalIds(
  externalIds: string[],
  options?: FindFreshSymplaIdsOptions & { onWarning?: (message: string) => void }
): Promise<Set<string>> {
  const env = options?.env ?? process.env;
  if (symplaIgnoreCache(env)) {
    return new Set();
  }

  const uri = (options?.mongoUri ?? env.MONGODB_URI ?? '').trim();
  const unique = [...new Set(externalIds.map((id) => id.trim()).filter(Boolean))];
  if (!uri || unique.length === 0) {
    return new Set();
  }

  const freshWithinMs = options?.freshWithinMs ?? SYMPPLA_MONGO_FRESH_WINDOW_MS;
  const nowMs = options?.nowMs ?? Date.now();
  const cutoff = nowMs - freshWithinMs;

  const client = new MongoClient(uri, {
    serverSelectionTimeoutMS: 15_000,
  });

  try {
    await client.connect();
    const col = client.db(dbNameFromUri(uri)).collection('events');
    const cutoffDate = new Date(cutoff);
    const cutoffIso = cutoffDate.toISOString();
    const rows = await col
      .find(
        {
          $and: [
            {
              $or: [
                { source: 'sympla', externalId: { $in: unique } },
                { source: 'sympla', external_id: { $in: unique } },
                {
                  linkedSources: { $elemMatch: { source: 'sympla', externalId: { $in: unique } } },
                },
              ],
            },
            { $or: [{ updatedAt: { $gte: cutoffDate } }, { updatedAt: { $gte: cutoffIso } }] },
          ],
        },
        {
          projection: {
            externalId: 1,
            external_id: 1,
            source: 1,
            linkedSources: 1,
            updatedAt: 1,
            artists: 1,
          },
        }
      )
      .toArray();

    const fresh = new Set<string>();
    for (const row of rows) {
      const doc = row as Record<string, unknown>;
      const ms = symplaEventUpdatedAtMs(doc.updatedAt);
      if (ms == null || ms < cutoff) continue;
      if (!symplaMongoDocHasArtists(doc)) continue;
      if (doc.source === 'sympla') {
        const id =
          typeof doc.externalId === 'string'
            ? doc.externalId
            : typeof doc.external_id === 'string'
              ? doc.external_id
              : '';
        if (id) fresh.add(id);
      }
      const links = Array.isArray(doc.linkedSources) ? doc.linkedSources : [];
      for (const link of links) {
        if (!link || typeof link !== 'object') continue;
        const source = String((link as { source?: string }).source || '');
        const externalId = String((link as { externalId?: string }).externalId || '');
        if (source === 'sympla' && externalId) fresh.add(externalId);
      }
    }
    return fresh;
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    options?.onWarning?.(
      `[Sympla Mongo] Consulta de IDs recentes falhou (${message}) — coletando páginas normalmente.`
    );
    return new Set();
  } finally {
    await client.close().catch(() => undefined);
  }
}