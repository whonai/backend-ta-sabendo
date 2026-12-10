/**
 * Recupera eventos Instagram que estavam em `pending` mas viraram `unconfirmed`
 * após `realignAllEventEngagement` no boot do servidor.
 *
 * Uso: npm run migrate:restore-instagram-pending
 *      npm run migrate:restore-instagram-pending -- --dry-run
 */
import mongoose from 'mongoose';
import EventModel from '../models/event';
import {
  connectMongoForScript,
  disconnectMongoForScript,
} from './mongoScriptConnect';

const LOG_PREFIX = '[migrate:restore-instagram-pending]';
const startedAt = Date.now();

function log(message: string): void {
  const elapsedMs = Date.now() - startedAt;
  const ts = new Date().toISOString().slice(11, 19);
  console.log(`${LOG_PREFIX} ${ts} +${elapsedMs}ms ${message}`);
}

const RESTORE_FILTER = {
  source: 'instagram',
  status: 'unconfirmed',
  confirmationsCount: { $lte: 0 },
  disputesCount: { $lte: 0 },
} as const;

log('script carregado (EventModel importado)');

async function main(): Promise<void> {
  const dryRun = process.argv.includes('--dry-run');
  log(`iniciando dryRun=${dryRun}`);

  const uriPresent = Boolean((process.env.MONGODB_URI ?? '').trim());
  const dbNameHint = (process.env.MONGODB_DB ?? '').trim() || 'ta_rolando (default)';
  log(`env MONGODB_URI=${uriPresent ? 'ok' : 'AUSENTE'} MONGODB_DB=${dbNameHint}`);

  if (!uriPresent) {
    throw new Error('MONGODB_URI ausente — crie server/.env com a URI do Atlas');
  }

  log('conectando ao Mongo (Atlas pode levar 10–20s)…');
  const connectStart = Date.now();
  try {
    await connectMongoForScript();
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    log(`falha ao conectar após ${Date.now() - connectStart}ms: ${message}`);
    throw err;
  }
  log(`mongo conectado em ${Date.now() - connectStart}ms database="${mongoose.connection.name}"`);

  if (mongoose.connection.name === 'test') {
    log('AVISO: database "test" — defina MONGODB_DB=ta_rolando no .env');
  }

  log('contando candidatos (source=instagram, status=unconfirmed, sem confirmações)…');
  const countStart = Date.now();
  const matched = await EventModel.countDocuments(RESTORE_FILTER);
  log(`countDocuments concluído em ${Date.now() - countStart}ms encontrados=${matched}`);

  if (matched === 0) {
    log('nada a fazer — encerrando');
    return;
  }

  if (dryRun) {
    log(`dry-run: ${matched} evento(s) seriam repostos para status=pending (nenhuma escrita)`);
    return;
  }

  log(`updateMany em ${matched} documento(s)…`);
  const updateStart = Date.now();
  const now = new Date().toISOString();
  const result = await EventModel.updateMany(RESTORE_FILTER, {
    $set: { status: 'pending', updatedAt: now },
  });
  log(`updateMany concluído em ${Date.now() - updateStart}ms modified=${result.modifiedCount}`);

  const pendingTotalStart = Date.now();
  const pendingTotal = await EventModel.countDocuments({ status: 'pending' });
  log(
    `pós-migração pending total=${pendingTotal} (count em ${Date.now() - pendingTotalStart}ms)`
  );
  log('concluído — recarregue a fila no admin');
}

main()
  .catch((err) => {
    const message = err instanceof Error ? err.message : String(err);
    log(`erro fatal: ${message}`);
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    log('desconectando mongo…');
    await disconnectMongoForScript();
    log(`fim total=${Date.now() - startedAt}ms`);
  });