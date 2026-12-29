import { MongoClient } from 'mongodb';
import { symplaIgnoreCache } from './symplaIgnoreCache.js';

export const SYMPPLA_MONGO_FRESH_WINDOW_MS = 24 * 60 * 60 * 1000;
export const SYMPPLA_MONGO_DISTANT_EVENT_FRESH_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
const NEAR_EVENT_HORIZON_MS = 7 * 24 * 60 * 60 * 1000;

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

function symplaMongoDocHasValidContent(doc: Record<string, unknown>): boolean {
  const title = typeof doc.title === 'string' ? doc.title.trim() : '';
  return title.length > 0;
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

function resolveEventStartMs(doc: Record<string, unknown>): number | null {
  const rawStart = doc.startDate ?? doc.date;
  return symplaEventUpdatedAtMs(rawStart);
}

export type FindFreshSymplaIdsOptions = {
  mongoUri?: string;
  freshWithinMs?: number;
  nowMs?: number;
  env?: NodeJS.ProcessEnv;
};

/**
 * IDs Sympla já presentes em `events` com `updatedAt` recente:
 * - Eventos nos próximos 7 dias: cache de 24h (captura mudanças de última hora)
 * - Eventos a mais de 7 dias: cache de 7 dias (evita re-raspar eventos distantes)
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

  const nearFreshMs = options?.freshWithinMs ?? SYMPPLA_MONGO_FRESH_WINDOW_MS;
  const distantFreshMs = options?.freshWithinMs ?? SYMPPLA_MONGO_DISTANT_EVENT_FRESH_WINDOW_MS;
  const maxWindowMs = Math.max(nearFreshMs, distantFreshMs);
  const nowMs = options?.nowMs ?? Date.now();
  const maxCutoffDate = new Date(nowMs - maxWindowMs);
  const maxCutoffIso = maxCutoffDate.toISOString();

  const client = new MongoClient(uri, {
    serverSelectionTimeoutMS: 15_000,
  });

  try {
    await client.connect();
    const col = client.db(dbNameFromUri(uri)).collection('events');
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
            { $or: [{ updatedAt: { $gte: maxCutoffDate } }, { updatedAt: { $gte: maxCutoffIso } }] },
          ],
        },
        {
          projection: {
            externalId: 1,
            external_id: 1,
            source: 1,
            linkedSources: 1,
            updatedAt: 1,
            title: 1,
            startDate: 1,
            date: 1,
          },
        }
      )
      .toArray();

    const fresh = new Set<string>();
    for (const row of rows) {
      const doc = row as Record<string, unknown>;
      const updatedMs = symplaEventUpdatedAtMs(doc.updatedAt);
      if (updatedMs == null) continue;
      if (!symplaMongoDocHasValidContent(doc)) continue;

      const eventStartMs = resolveEventStartMs(doc);
      const isNearEvent = eventStartMs != null && eventStartMs - nowMs <= NEAR_EVENT_HORIZON_MS;
      const requiredFreshMs = isNearEvent ? nearFreshMs : distantFreshMs;
      if (updatedMs < nowMs - requiredFreshMs) continue;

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
