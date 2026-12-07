/**
 * Conexão Mongo para scripts CLI — evita importar `db.ts` / EventModel (ESM motor-sympla).
 */
import dotenv from 'dotenv';
import path from 'path';
import mongoose from 'mongoose';
import {
  buildMongooseConnectOptions,
  mongoUriForLog,
  resolveMongodbUriForScripts,
} from '../db/mongoConnectionConfig';

dotenv.config({ path: path.resolve(__dirname, '../../.env') });
dotenv.config();

export async function connectMongoForScript(): Promise<void> {
  const uri = resolveMongodbUriForScripts();
  await mongoose.connect(uri, buildMongooseConnectOptions(uri));
  console.log(`[mongo] ${mongoUriForLog(uri)}`);
}

export async function disconnectMongoForScript(): Promise<void> {
  await mongoose.disconnect().catch(() => undefined);
}