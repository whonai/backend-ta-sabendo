/**
 * Conexão Mongo para scripts CLI — não importa models nem mappers (evita ESM do motor-sympla).
 */
import mongoose from 'mongoose';

const LOCAL_MONGODB_URI = 'mongodb://127.0.0.1:27017/ta_rolando';

function normalizeMongoUri(raw: string | undefined): string {
  if (!raw) return '';
  return raw.trim().replace(/^['"]|['"]$/g, '');
}

function resolveMongodbUri(): string {
  const isProduction = process.env.NODE_ENV === 'production';

  if (isProduction) {
    const uri = normalizeMongoUri(process.env.MONGODB_URI);
    if (!uri) {
      throw new Error('[db] MONGODB_URI é obrigatório com NODE_ENV=production.');
    }
    return uri;
  }

  const envUri = normalizeMongoUri(process.env.MONGODB_URI);
  const isAtlasUri =
    Boolean(envUri) &&
    (envUri.includes('mongodb.net') || envUri.startsWith('mongodb+srv://'));

  if (isAtlasUri) return envUri;

  const preferLocal =
    String(process.env.DEV_USE_LOCAL_MONGODB ?? 'true').toLowerCase() === 'true';
  if (preferLocal) return LOCAL_MONGODB_URI;
  return envUri || LOCAL_MONGODB_URI;
}

function buildMongooseConnectOptions(uri: string): mongoose.ConnectOptions {
  const isAtlas = uri.includes('mongodb.net') || uri.startsWith('mongodb+srv://');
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

export async function connectMongoForScript(maxAttempts = 5): Promise<typeof mongoose.connection> {
  if (mongoose.connection.readyState === 1) return mongoose.connection;

  const uri = resolveMongodbUri();
  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      await mongoose.connect(uri, buildMongooseConnectOptions(uri));
      // eslint-disable-next-line no-console
      console.log(`[db] Conectado (${process.env.MONGODB_DB || 'ta_rolando'})`);
      return mongoose.connection;
    } catch (err) {
      lastError = err;
      if (attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, 4_000));
      }
    }
  }

  throw lastError;
}