import path from 'path';
import mongoose from 'mongoose';
import dotenv from 'dotenv';
import EventModel from './models/event';
import UrbanReportModel from './models/urbanReport';
import StreetModel from './models/street';
import VenueModel from './models/venue';
import UserModel from './models/user';
import ModerationFlagModel from './models/moderationFlag';
import {
  buildSeedEvents,
  buildSeedUrbanReports,
  seedModerationFlags,
  seedStreets,
  seedVenues,
} from './seedData';
import { hashPassword } from './auth/token';
import { isLegacyEventDoc } from './mappers';
import { closeStaleNonCuratedPastEvents, syncCuratedCatalog } from './services/curatedCatalogSync';
import { purgeExpiredEphemeralEvents } from './services/ephemeralEventPurge';
import { realignAllEventEngagement } from './services/eventEngagement';

dotenv.config();
dotenv.config({ path: path.join(__dirname, '..', '..', '.env') });

/** Dev local: não depende de IP no MongoDB Atlas (evita queda diária do back). */
const LOCAL_MONGODB_URI = 'mongodb://127.0.0.1:27017/ta_rolando';

function normalizeMongoUri(raw: string | undefined): string {
  if (!raw) return '';
  return raw.trim().replace(/^['"]|['"]$/g, '');
}

/** Para logs em produção — nunca loga usuário/senha. */
export function mongoUriForLog(uri: string): string {
  const match = uri.match(/^mongodb(\+srv)?:\/\/([^@]+@)?([^/?]+)/i);
  if (!match) return '(MONGODB_URI inválida)';
  const host = match[3] ?? '?';
  return `mongodb${match[1] ?? ''}://***@${host}/...`;
}

/** Compara Render vs local: usuário, tamanhos, aspas extras (sem expor senha). */
export function logMongoEnvDiagnostics(): void {
  const raw = process.env.MONGODB_URI ?? '';
  const normalized = normalizeMongoUri(raw);
  const userMatch = normalized.match(/^mongodb(?:\+srv)?:\/\/([^:@/]+)/i);
  const username = userMatch?.[1] ?? '(usuário não parseado)';
  const rawTrim = raw.trim();
  // eslint-disable-next-line no-console
  console.log('[db] diagnóstico MONGODB_URI', {
    userFromUri: username,
    rawLength: raw.length,
    normalizedLength: normalized.length,
    extraWhitespace: raw.length !== rawTrim.length,
    hadWrappingQuotes: /^['"]/.test(rawTrim) && /['"]$/.test(rawTrim),
    host: mongoUriForLog(normalized || MONGODB_URI),
    dbName: process.env.MONGODB_DB || 'ta_rolando',
    nodeEnv: process.env.NODE_ENV ?? '(unset)',
  });
}

function resolveMongodbUri(): string {
  const isProduction = process.env.NODE_ENV === 'production';

  if (isProduction) {
    const uri = normalizeMongoUri(process.env.MONGODB_URI);
    if (!uri) {
      throw new Error(
        '[db] MONGODB_URI é obrigatório com NODE_ENV=production (ex.: connection string do MongoDB Atlas).'
      );
    }
    return uri;
  }

  const preferLocal =
    String(process.env.DEV_USE_LOCAL_MONGODB ?? 'true').toLowerCase() === 'true';
  if (preferLocal) {
    return LOCAL_MONGODB_URI;
  }
  return normalizeMongoUri(process.env.MONGODB_URI) || LOCAL_MONGODB_URI;
}

const MONGODB_URI = resolveMongodbUri();

const MONGOOSE_ATLAS_OPTIONS = {
  dbName: process.env.MONGODB_DB || 'ta_rolando',
  serverSelectionTimeoutMS: 25_000,
  authSource: 'admin',
};

async function needsReseed(): Promise<boolean> {
  const sample = await EventModel.findOne().lean();
  if (!sample) return true;
  return isLegacyEventDoc(sample as Record<string, unknown>);
}

async function reseedAll(): Promise<void> {
  const curatedVenueIds = seedVenues.map(v => v.id);
  await Promise.all([
    EventModel.deleteMany({}),
    UrbanReportModel.deleteMany({}),
    StreetModel.deleteMany({}),
    VenueModel.deleteMany({ id: { $in: curatedVenueIds } }),
    ModerationFlagModel.deleteMany({}),
  ]);
  await EventModel.insertMany(buildSeedEvents(new Date()));
  await UrbanReportModel.insertMany(buildSeedUrbanReports(new Date()));
  await StreetModel.insertMany(seedStreets);
  await VenueModel.insertMany(seedVenues.map(v => ({ ...v, source: 'curated' })));
  await ModerationFlagModel.insertMany(seedModerationFlags);
}

async function seedUsersIfEmpty(): Promise<void> {
  const count = await UserModel.countDocuments();
  if (count > 0) return;

  await UserModel.create({
    id: 'user_current',
    email: 'naiaragms2018@gmail.com',
    passwordHash: hashPassword('admin123'),
    name: 'Naiara Gomes',
    avatarUrl:
      'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=200&q=80',
    isAdmin: true,
    role: 'admin',
    reputationLevel: 'Muito Confiável',
    trustworthinessScore: 94,
  });

  await UserModel.create({
    id: 'usr_demo',
    email: 'demo@tarolando.app',
    passwordHash: hashPassword('demo123'),
    name: 'Usuário Demo',
    avatarUrl:
      'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=200&q=80',
    isAdmin: false,
    role: 'user',
    reputationLevel: 'Colaborador',
    trustworthinessScore: 75,
  });
}

async function sleep(ms: number): Promise<void> {
  await new Promise(resolve => setTimeout(resolve, ms));
}

/** Expõe erro por shard (timeout, TLS, auth) — útil nos logs do Render. */
function logMongoTopologyDetails(err: unknown): void {
  if (!err || typeof err !== 'object' || !('reason' in err)) return;
  const reason = (err as { reason?: { servers?: Map<string, { error?: unknown; type?: string }> } })
    .reason;
  const servers = reason?.servers;
  if (!servers) return;
  for (const [host, desc] of servers) {
    // eslint-disable-next-line no-console
    console.error(`[db] shard ${host} type=${desc?.type}`, desc?.error ?? '');
  }
}

export async function connectDb(maxAttempts = 5): Promise<typeof mongoose.connection> {
  if (process.env.NODE_ENV === 'production') {
    logMongoEnvDiagnostics();
  }
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      if (mongoose.connection.readyState !== 0) {
        await mongoose.disconnect();
      }
      // eslint-disable-next-line no-console
      console.log(
        `[db] Conectando ao MongoDB (tentativa ${attempt}/${maxAttempts}) → ${mongoUriForLog(MONGODB_URI)}`
      );
      await mongoose.connect(MONGODB_URI, MONGOOSE_ATLAS_OPTIONS);
      lastError = undefined;
      break;
    } catch (err) {
      lastError = err;
      logMongoTopologyDetails(err);
      // eslint-disable-next-line no-console
      console.error(`[db] Falha na tentativa ${attempt}/${maxAttempts}`, err);
      if (attempt < maxAttempts) {
        await sleep(4_000);
      }
    }
  }
  if (lastError) {
    throw lastError;
  }

  if (process.env.SEED_FORCE === 'true') {
    await reseedAll();
  } else if (process.env.SEED_ON_EMPTY === 'true' && (await needsReseed())) {
    const empty = !(await EventModel.findOne().lean());
    if (empty) await reseedAll();
  }

  if (process.env.SYNC_CURATED_ON_BOOT === 'true') {
    await syncCuratedCatalog(new Date());
    await closeStaleNonCuratedPastEvents(new Date());
  } else {
    await realignAllEventEngagement();
  }

  await purgeExpiredEphemeralEvents(new Date());

  await seedUsersIfEmpty();

  return mongoose.connection;
}

export default mongoose;
