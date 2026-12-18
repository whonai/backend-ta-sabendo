import { MongoClient } from 'mongodb';
import {
  TICKETMAKER_CHECKPOINT_COLLECTION,
  TICKETMAKER_CHECKPOINT_ID,
} from './ticketmakerConstants';

export type TicketmakerIngestCheckpoint = {
  key: string;
  nextDetailIndex: number;
  updatedAt: string;
  partial?: boolean;
};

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

export async function loadTicketmakerCheckpoint(
  mongoUri?: string
): Promise<TicketmakerIngestCheckpoint | null> {
  const uri = (mongoUri ?? process.env.MONGODB_URI ?? '').trim();
  if (!uri) return null;
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 12_000 });
  try {
    await client.connect();
    const row = await client
      .db(dbNameFromUri(uri))
      .collection(TICKETMAKER_CHECKPOINT_COLLECTION)
      .findOne({ key: TICKETMAKER_CHECKPOINT_ID });
    if (!row) return null;
    return {
      key: TICKETMAKER_CHECKPOINT_ID,
      nextDetailIndex: Number(row.nextDetailIndex ?? 0),
      updatedAt: String(row.updatedAt || ''),
      partial: row.partial === true,
    };
  } catch {
    return null;
  } finally {
    await client.close().catch(() => undefined);
  }
}

export async function saveTicketmakerCheckpoint(
  patch: Pick<TicketmakerIngestCheckpoint, 'nextDetailIndex' | 'partial'>,
  mongoUri?: string
): Promise<void> {
  const uri = (mongoUri ?? process.env.MONGODB_URI ?? '').trim();
  if (!uri) return;
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 12_000 });
  try {
    await client.connect();
    await client
      .db(dbNameFromUri(uri))
      .collection(TICKETMAKER_CHECKPOINT_COLLECTION)
      .updateOne(
        { key: TICKETMAKER_CHECKPOINT_ID },
        {
          $set: {
            key: TICKETMAKER_CHECKPOINT_ID,
            nextDetailIndex: patch.nextDetailIndex,
            partial: patch.partial === true,
            updatedAt: new Date().toISOString(),
          },
        },
        { upsert: true }
      );
  } finally {
    await client.close().catch(() => undefined);
  }
}