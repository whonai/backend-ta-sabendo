import type mongoose from 'mongoose';

const LOCAL_MONGODB_URI = 'mongodb://127.0.0.1:27017/ta_rolando';

export function normalizeMongoUri(raw: string | undefined): string {
  if (!raw) return '';
  return raw.trim().replace(/^['"]|['"]$/g, '');
}

/** Para logs — sem usuário/senha. */
export function mongoUriForLog(uri: string): string {
  const match = uri.match(/^mongodb(\+srv)?:\/\/([^@]+@)?([^/?]+)/i);
  if (!match) return '(URI inválida)';
  const host = match[3] ?? '?';
  return `mongodb${match[1] ?? ''}://***@${host}/...`;
}

/** Mesma regra do `db.ts`, sem importar models. */
export function resolveMongodbUriForScripts(): string {
  const isProduction = process.env.NODE_ENV === 'production';
  if (isProduction) {
    const uri = normalizeMongoUri(process.env.MONGODB_URI);
    if (!uri) {
      throw new Error('MONGODB_URI é obrigatório com NODE_ENV=production.');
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

export function buildMongooseConnectOptions(uri: string): mongoose.ConnectOptions {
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