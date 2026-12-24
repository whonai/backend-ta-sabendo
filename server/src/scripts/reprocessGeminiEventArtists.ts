/**
 * Reprocessa artists (Sympla, Ingresse, Bilheteria Digital, Pida) via Gemini + grava no Mongo.
 *
 * Uso:
 *   npm run migrate:gemini-artists
 *   MIGRATE_LIMIT=500 DRY_RUN=1 npm run migrate:gemini-artists
 */
import dotenv from 'dotenv';
import path from 'path';
import mongoose from 'mongoose';
import { reprocessGeminiEventArtists } from '../services/events/reprocessGeminiEventArtists';

dotenv.config();
dotenv.config({ path: path.join(__dirname, '..', '..', '.env') });

async function main(): Promise<void> {
  const uri = process.env.MONGODB_URI?.trim();
  if (!uri) throw new Error('MONGODB_URI não definido');
  const dbName = process.env.MONGODB_DB?.trim() || 'ta_rolando';
  await mongoose.connect(uri, { dbName });

  const limitRaw = process.env.MIGRATE_LIMIT?.trim();
  const limit = limitRaw ? Number(limitRaw) : 0;
  const dryRun = process.env.DRY_RUN?.trim() === '1';
  const concurrency = Number(process.env.GEMINI_ARTISTS_CONCURRENCY || 3);

  const result = await reprocessGeminiEventArtists({ limit, dryRun, concurrency });

  // eslint-disable-next-line no-console
  console.log(
    `[migrate:gemini-artists] scanned=${result.scanned} updated=${result.updated} categoryUpdated=${result.categoryUpdated} geminiCalls=${result.geminiCalls} cleared=${result.clearedArtists} dryRun=${dryRun}`
  );
  await mongoose.disconnect();
  process.exit(0);
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error(err);
  process.exit(1);
});