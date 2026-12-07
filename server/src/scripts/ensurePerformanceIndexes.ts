/**
 * Índices de performance (MongoDB). Idempotente.
 *
 * Não importa `EventModel` (evita ESM do motor-sympla via eventGeoGuard).
 *
 * Uso: npm run indexes:ensure (raiz ou server)
 */
import mongoose from 'mongoose';
import dotenv from 'dotenv';
import path from 'path';
import UserModel from '../models/user';
import EventParticipationModel from '../models/eventParticipation';
import { EVENT_COLLECTION_INDEX_SPECS } from '../db/eventCollectionIndexSpecs';
import { ensureCollectionIndex } from '../db/ensureCollectionIndex';
import {
  buildMongooseConnectOptions,
  mongoUriForLog,
  resolveMongodbUriForScripts,
} from '../db/mongoConnectionConfig';

dotenv.config({ path: path.resolve(__dirname, '../../.env') });
dotenv.config();

// Log imediato (antes do connect) — stdout às vezes parece “travado” com tsx/Atlas.
console.log('[indexes] Script carregado.');

async function ensureEventCollectionIndexes(): Promise<string[]> {
  const db = mongoose.connection.db;
  if (!db) throw new Error('MongoDB não conectado');
  const collection = db.collection('events');
  const created: string[] = [];
  for (const spec of EVENT_COLLECTION_INDEX_SPECS) {
    const label = spec.options.name ?? JSON.stringify(spec.key);
    console.log(`[indexes] events → ${label}…`);
    const name = await ensureCollectionIndex(collection, spec);
    created.push(name);
  }
  return created;
}

async function main(): Promise<void> {
  const uri = resolveMongodbUriForScripts();
  const options = buildMongooseConnectOptions(uri);
  console.log(
    `[indexes] Conectando em ${mongoUriForLog(uri)} (db=${options.dbName})…`
  );
  await mongoose.connect(uri, options);
  console.log('[indexes] Conectado ao MongoDB');

  const eventIndexNames = await ensureEventCollectionIndexes();
  console.log('[indexes] events (collection):', eventIndexNames);

  const userIndexes = await UserModel.syncIndexes();
  const participationIndexes = await EventParticipationModel.syncIndexes();

  console.log('[indexes] users:', userIndexes);
  console.log('[indexes] event_participations:', participationIndexes);

  await mongoose.disconnect();
  console.log('[indexes] Concluído.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});