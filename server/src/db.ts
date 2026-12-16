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
import {
  purgeExpiredEphemeralEvents,
  purgeOrphanEventParticipations,
} from './services/ephemeralEventPurge';
import { realignAllEventEngagement } from './services/eventEngagement';
import { upsertEventWithEnrichment } from './services/events/eventIngestionService';

dotenv.config();
dotenv.config({ path: path.join(__dirname, '..', '.env') });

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

  const envUri = normalizeMongoUri(process.env.MONGODB_URI);
  const isAtlasUri =
    Boolean(envUri) &&
    (envUri.includes('mongodb.net') || envUri.startsWith('mongodb+srv://'));

  if (isAtlasUri) {
    return envUri;
  }

  const preferLocal =
    String(process.env.DEV_USE_LOCAL_MONGODB ?? 'true').toLowerCase() === 'true';
  if (preferLocal) {
    return LOCAL_MONGODB_URI;
  }
  return envUri || LOCAL_MONGODB_URI;
}

function getMongodbUri(): string {
  return resolveMongodbUri();
}

function buildMongooseConnectOptions(uri: string): mongoose.ConnectOptions {
  const isAtlas =
    uri.includes('mongodb.net') || uri.startsWith('mongodb+srv://');
  const forceIpv4 =
    isAtlas &&
    (process.env.NODE_ENV === 'production' ||
      String(process.env.MONGODB_FORCE_IPV4 ?? 'true').toLowerCase() === 'true');
  return {
    dbName: process.env.MONGODB_DB || 'ta_rolando',
    serverSelectionTimeoutMS: 25_000,
    authSource: 'admin',
    ...(forceIpv4 ? { family: 4 as const } : {}),
  };
}

let mongoConnectHintsLogged = false;

function mongoErrorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  return String(err);
}

/** Uma linha de dica na primeira falha (sem stack trace). */
function logMongoFailureHintOnce(err: unknown): void {
  if (mongoConnectHintsLogged) return;
  mongoConnectHintsLogged = true;
  const msg = mongoErrorMessage(err);
  if (msg.includes('Authentication failed') || msg.includes('bad auth')) {
    // eslint-disable-next-line no-console
    console.error('[db] Dica: conferir usuário/senha na MONGODB_URI (Database Access no Atlas).');
    return;
  }
  if (msg.includes('whitelist') || msg.includes('alert number 80')) {
    // eslint-disable-next-line no-console
    console.error('[db] Dica: liberar IPs de saída do Render (ou 0.0.0.0/0) em Atlas → Network Access.');
  }
}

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
  for (const event of buildSeedEvents(new Date())) {
    const doc = event as unknown as Record<string, unknown>;
    await upsertEventWithEnrichment(
      { ...doc, source: doc.source || 'curated' },
      { bindToId: true, authoritative: true }
    );
  }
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

/** Tarefas pesadas de boot — uma vez por processo, nunca em cada request. */
async function runBootMaintenance(): Promise<void> {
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
  await purgeOrphanEventParticipations();

  await seedUsersIfEmpty();
}

let bootMaintenanceDone = false;
let bootMaintenancePromise: Promise<void> | null = null;

async function ensureBootMaintenanceOnce(): Promise<void> {
  if (bootMaintenanceDone) return;
  if (!bootMaintenancePromise) {
    bootMaintenancePromise = runBootMaintenance()
      .then(() => {
        bootMaintenanceDone = true;
      })
      .finally(() => {
        bootMaintenancePromise = null;
      });
  }
  await bootMaintenancePromise;
}

function waitForMongoOpen(timeoutMs: number): Promise<void> {
  if (mongoose.connection.readyState === 1) {
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error('MongoDB connection timeout aguardando estado connected')),
      timeoutMs
    );
    const cleanup = () => {
      clearTimeout(timer);
      mongoose.connection.off('connected', onConnected);
      mongoose.connection.off('error', onError);
    };
    const onConnected = () => {
      cleanup();
      resolve();
    };
    const onError = (err: unknown) => {
      cleanup();
      reject(err);
    };
    mongoose.connection.once('connected', onConnected);
    mongoose.connection.once('error', onError);
  });
}

let connectInFlight: Promise<typeof mongoose.connection> | null = null;

async function connectDbInternal(
  maxAttempts: number,
  quiet: boolean,
  skipBootMaintenance: boolean
): Promise<typeof mongoose.connection> {
  let lastError: unknown;
  let loggedConnect = false;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      if (mongoose.connection.readyState === 1) {
        return mongoose.connection;
      }
      if (mongoose.connection.readyState === 2) {
        await waitForMongoOpen(25_000);
        return mongoose.connection;
      }
      if (!quiet && !loggedConnect) {
        loggedConnect = true;
        // eslint-disable-next-line no-console
        console.log(`[db] Conectando ao MongoDB → ${mongoUriForLog(getMongodbUri())}`);
      }
      const uri = getMongodbUri();
      await mongoose.connect(uri, buildMongooseConnectOptions(uri));
      mongoConnectHintsLogged = false;
      lastError = undefined;
      break;
    } catch (err) {
      lastError = err;
      const isLast = attempt === maxAttempts;
      if (!quiet && (attempt === 1 || isLast)) {
        // eslint-disable-next-line no-console
        console.error(
          `[db] Falha ao conectar${isLast ? ` (${maxAttempts} tentativas)` : ''}: ${mongoErrorMessage(err)}`
        );
        if (attempt === 1) logMongoFailureHintOnce(err);
      }
      if (attempt < maxAttempts) {
        await sleep(4_000);
      }
    }
  }
  if (lastError) {
    throw lastError;
  }

  if (!skipBootMaintenance) {
    await ensureBootMaintenanceOnce();
  }
  return mongoose.connection;
}

export async function disconnectDb(): Promise<void> {
  if (mongoose.connection.readyState === 0) return;
  await mongoose.disconnect();
}

/** Garante Mongo conectado; reutiliza conexão — não reconecta nem roda boot pesado a cada chamada. */
export async function connectDb(
  maxAttempts = 5,
  opts?: { quiet?: boolean; skipBootMaintenance?: boolean }
): Promise<typeof mongoose.connection> {
  if (mongoose.connection.readyState === 1) {
    return mongoose.connection;
  }
  if (mongoose.connection.readyState === 2) {
    await waitForMongoOpen(25_000);
    return mongoose.connection;
  }

  if (!connectInFlight) {
    const quiet = opts?.quiet === true;
    const skipBoot = opts?.skipBootMaintenance === true;
    connectInFlight = connectDbInternal(maxAttempts, quiet, skipBoot).finally(() => {
      connectInFlight = null;
    });
  }
  return connectInFlight;
}

/** Alias explícito para rotas (ex.: auth) — mesmo comportamento de connectDb. */
export const ensureDb = connectDb;

export default mongoose;
