import type { Collection } from 'mongodb';
import { buildScraperRunPersistMeta } from './scraperRunAdminMeta';

export async function insertScraperRunRecord(
  col: Collection,
  base: Record<string, unknown>
): Promise<void> {
  let doc: Record<string, unknown> = { ...base };
  try {
    const meta = buildScraperRunPersistMeta(doc as Parameters<typeof buildScraperRunPersistMeta>[0]);
    doc = { ...doc, ...meta };
  } catch {
    /* metadados opcionais — não bloqueia a coleta */
  }
  await col.insertOne(doc);
}