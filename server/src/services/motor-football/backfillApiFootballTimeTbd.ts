import { MongoClient, ObjectId, type AnyBulkWriteOperation, type Document } from 'mongodb';
import {
  formatYmdInBahia,
  isValidYmd,
  parseIsoToBahiaSchedule,
} from '../../utils/eventSchedule';
import { attachPublicListScheduleFields } from './apiFootballIngestSchedule';
import {
  isBahiaEarlyMorningClock,
  resolveApiNinjasMatchKickoff,
} from './apiNinjasMatchKickoff';

const BATCH_SIZE = 250;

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

function startDateAsDate(raw: unknown): Date | null {
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) return raw;
  if (typeof raw === 'string' && raw.trim()) {
    const parsed = new Date(raw);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  return null;
}

function eventYmdFromDoc(doc: Record<string, unknown>): string | null {
  if (isValidYmd(doc.date)) return doc.date;
  const start = startDateAsDate(doc.startDate);
  if (start) return parseIsoToBahiaSchedule(start.toISOString()).date;
  return null;
}

function docNeedsTimeTbdBackfill(doc: Record<string, unknown>): boolean {
  const startTime = typeof doc.startTime === 'string' ? doc.startTime : '';
  if (isBahiaEarlyMorningClock(startTime)) return true;
  const start = startDateAsDate(doc.startDate);
  if (start) {
    const { startTime: fromStart } = parseIsoToBahiaSchedule(start.toISOString());
    if (isBahiaEarlyMorningClock(fromStart)) return true;
  }
  return false;
}

function buildTimeTbdPatch(doc: Record<string, unknown>, nowIso: string): Record<string, unknown> | null {
  const ymd = eventYmdFromDoc(doc);
  if (!ymd) return null;

  const kickoff = resolveApiNinjasMatchKickoff({ date: ymd, start_time: null });
  const patch: Record<string, unknown> = {
    timeTbd: true,
    startDate: new Date(kickoff.startIso),
    updatedAt: nowIso,
  };
  attachPublicListScheduleFields(patch);
  return patch;
}

export type BackfillApiFootballTimeTbdResult = {
  scanned: number;
  updated: number;
};

export async function backfillFutureApiFootballTimeTbd(options?: {
  mongoUri?: string;
}): Promise<BackfillApiFootballTimeTbdResult> {
  const uri = (options?.mongoUri ?? process.env.MONGODB_URI ?? '').trim();
  if (!uri) throw new Error('MONGODB_URI não configurada');

  const todayYmd = formatYmdInBahia(new Date());
  const minStart = new Date(`${todayYmd}T03:00:00.000Z`);

  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 25_000 });
  let scanned = 0;
  let updated = 0;
  const nowIso = new Date().toISOString();

  try {
    await client.connect();
    const col = client.db(dbNameFromUri(uri)).collection('events');

    const cursor = col
      .find(
        {
          source: 'api_football',
          $or: [
            { date: { $gte: todayYmd } },
            { startDate: { $gte: minStart } },
          ],
        },
        {
          projection: {
            _id: 1,
            date: 1,
            startDate: 1,
            startTime: 1,
            timeTbd: 1,
          },
        }
      )
      .batchSize(BATCH_SIZE);

    let bulk: AnyBulkWriteOperation<Document>[] = [];

    const flush = async (): Promise<void> => {
      if (bulk.length === 0) return;
      const result = await col.bulkWrite(bulk, { ordered: false });
      updated += result.modifiedCount ?? 0;
      bulk = [];
    };

    for await (const row of cursor) {
      scanned += 1;
      const doc = row as Record<string, unknown>;
      if (doc.timeTbd === true && !docNeedsTimeTbdBackfill(doc)) continue;
      if (!docNeedsTimeTbdBackfill(doc)) continue;

      const $set = buildTimeTbdPatch(doc, nowIso);
      if (!$set) continue;

      const rowId = doc._id;
      if (!(rowId instanceof ObjectId)) continue;

      bulk.push({
        updateOne: {
          filter: { _id: rowId },
          update: { $set },
        },
      });

      if (bulk.length >= BATCH_SIZE) {
        await flush();
      }
    }

    await flush();

    return { scanned, updated };
  } finally {
    await client.close();
  }
}