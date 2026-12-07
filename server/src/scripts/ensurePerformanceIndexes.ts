/**
 * Índices de performance (MongoDB). Idempotente — `syncIndexes` não remove índices extras.
 *
 * Uso: cd server && npx ts-node --transpile-only src/scripts/ensurePerformanceIndexes.ts
 */
import mongoose from 'mongoose';
import dotenv from 'dotenv';
import path from 'path';
import UserModel from '../models/user';
import EventModel from '../models/event';
import EventParticipationModel from '../models/eventParticipation';

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

async function main(): Promise<void> {
  const uri = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/ta-rolando';
  await mongoose.connect(uri);
  console.log('[indexes] Conectado ao MongoDB');

  UserModel.schema.index({ createdAt: -1 }, { name: 'users_created_at_desc' });
  UserModel.schema.index({ isActive: 1, createdAt: -1 }, { name: 'users_active_createdAt_desc' });

  EventParticipationModel.schema.index(
    { eventId: 1, userId: 1 },
    { name: 'participation_event_user' }
  );

  const userIndexes = await UserModel.syncIndexes();
  const eventIndexes = await EventModel.syncIndexes();
  const participationIndexes = await EventParticipationModel.syncIndexes();

  console.log('[indexes] users:', userIndexes);
  console.log('[indexes] events:', eventIndexes);
  console.log('[indexes] event_participations:', participationIndexes);

  await mongoose.disconnect();
  console.log('[indexes] Concluído.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});