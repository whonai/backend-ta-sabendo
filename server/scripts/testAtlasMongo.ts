/**
 * Teste de conexão MongoDB Atlas (mesmo critério do Compass).
 *
 * 1. Cole a URI completa em MONGODB_URI abaixo (com usuário e senha).
 * 2. Na pasta server: npm run test:atlas
 *
 * NÃO commite no Git com senha real.
 */
import mongoose from 'mongoose';

// ========== PREENCHA AQUI ==========
const MONGODB_URI = 'COLE_SUA_URI_AQUI';
const MONGODB_DB = 'ta_rolando';
// ====================================

async function main(): Promise<void> {
  if (!MONGODB_URI || MONGODB_URI.includes('COLE_SUA_URI')) {
    // eslint-disable-next-line no-console
    console.error('Abra server/scripts/testAtlasMongo.ts e cole sua MONGODB_URI na constante.');
    process.exit(1);
  }

  const safe = MONGODB_URI.replace(/:([^@/]+)@/, ':****@');
  // eslint-disable-next-line no-console
  console.log('Testando conexão:', safe);

  try {
    await mongoose.connect(MONGODB_URI, {
      dbName: MONGODB_DB,
      serverSelectionTimeoutMS: 20_000,
      authSource: 'admin',
    });
    // eslint-disable-next-line no-console
    console.log('OK — conectou ao Atlas.');
    // eslint-disable-next-line no-console
    console.log('Host:', mongoose.connection.host);
    // eslint-disable-next-line no-console
    console.log('Database:', mongoose.connection.db?.databaseName);
    await mongoose.disconnect();
    process.exit(0);
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('FALHOU — URI/senha/rede. Detalhe:');
    // eslint-disable-next-line no-console
    console.error(err);
    process.exit(1);
  }
}

void main();