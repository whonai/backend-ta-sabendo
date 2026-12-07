/**
 * Reset controlado para validar motor Sympla × admin × mapa.
 *
 * Uso (sempre comece com dry-run):
 *   DRY_RUN=1 npx ts-node --transpile-only src/scripts/resetEventsForMotorValidation.ts
 *
 * Só Sympla/Instagram (preserva cadastro manual admin):
 *   CONFIRM=YES SOURCE_ONLY=sympla,instagram npx ts-node --transpile-only src/scripts/resetEventsForMotorValidation.ts
 *
 * Zerar tudo de eventos + participações (+ opcionais):
 *   CONFIRM=YES CLEAR_ALL_EVENTS=1 CLEAR_SCRAPER_RUNS=1 npx ts-node ...
 *
 * Backup JSONL (opcional):
 *   BACKUP_DIR=./backups CONFIRM=YES CLEAR_ALL_EVENTS=1 npx ts-node ...
 *
 * Após limpar: reinicie o API (cache GET /events in-memory 45s) e rode a coleta.
 */
import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import mongoose from 'mongoose';
import {
  buildMongooseConnectOptions,
  mongoUriForLog,
  resolveMongodbUriForScripts,
} from '../db/mongoConnectionConfig';

dotenv.config({ path: path.resolve(__dirname, '../../.env') });
dotenv.config();

const COLLECTION_EVENTS = 'events';
const COLLECTION_PARTICIPATIONS = 'eventparticipations';
const COLLECTION_MOTOR_MIRROR = 'motor';
const COLLECTION_SCRAPER_RUNS = 'scraper_runs';

type Counts = Record<string, number>;

async function countCollections(db: mongoose.mongo.Db): Promise<Counts> {
  const names = [
    COLLECTION_EVENTS,
    COLLECTION_PARTICIPATIONS,
    COLLECTION_MOTOR_MIRROR,
    COLLECTION_SCRAPER_RUNS,
    'instagram_stories',
    'instagram_collection_jobs',
    'moderationflags',
    'venues',
    'users',
  ];
  const out: Counts = {};
  for (const name of names) {
    try {
      out[name] = await db.collection(name).countDocuments();
    } catch {
      out[name] = -1;
    }
  }
  return out;
}

function parseSourceOnly(raw: string | undefined): string[] | null {
  const v = (raw ?? '').trim();
  if (!v) return null;
  return v
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

/** Eventos que não vêm do motor — revisar antes de apagar tudo. */
async function listManualEventSamples(db: mongoose.mongo.Db, limit = 20): Promise<void> {
  const col = db.collection(COLLECTION_EVENTS);
  const manualFilter = {
    $or: [
      { origin: 'platform' },
      { source: { $exists: false } },
      { source: null },
      { source: '' },
      { source: { $nin: ['sympla', 'instagram'] } },
    ],
  };
  const n = await col.countDocuments(manualFilter);
  console.log(`\n[eventos manuais / fora sympla+instagram] total: ${n}`);
  if (n === 0) return;
  const rows = await col
    .find(manualFilter, {
      projection: { id: 1, title: 1, source: 1, origin: 1, status: 1, citySlug: 1 },
    })
    .limit(limit)
    .toArray();
  for (const row of rows) {
    console.log(
      `  · ${row.id} | source=${row.source ?? '-'} origin=${row.origin ?? '-'} | ${String(row.title ?? '').slice(0, 50)}`
    );
  }
  if (n > limit) {
    console.log(`  … +${n - limit} (exporte no Atlas se precisar guardar)`);
  }
}

async function backupEvents(
  db: mongoose.mongo.Db,
  backupDir: string,
  deleteFilter: Record<string, unknown>
): Promise<string> {
  const dir = path.resolve(backupDir);
  fs.mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const file = path.join(dir, `events-backup-${stamp}.jsonl`);
  const cursor = db.collection(COLLECTION_EVENTS).find(deleteFilter);
  const stream = fs.createWriteStream(file, { encoding: 'utf8' });
  let n = 0;
  for await (const doc of cursor) {
    stream.write(`${JSON.stringify(doc)}\n`);
    n += 1;
  }
  await new Promise<void>((resolve, reject) => {
    stream.end(() => resolve());
    stream.on('error', reject);
  });
  console.log(`[backup] ${n} documento(s) → ${file}`);
  return file;
}

async function main(): Promise<void> {
  const dryRun = String(process.env.DRY_RUN ?? '1').toLowerCase() !== '0';
  const confirm = String(process.env.CONFIRM ?? '').toUpperCase() === 'YES';
  const clearAll = String(process.env.CLEAR_ALL_EVENTS ?? '').toLowerCase() === '1';
  const sourceOnly = parseSourceOnly(process.env.SOURCE_ONLY);
  const clearScraperRuns = String(process.env.CLEAR_SCRAPER_RUNS ?? '').toLowerCase() === '1';
  const clearMotorMirror = String(process.env.CLEAR_MOTOR_MIRROR ?? '').toLowerCase() === '1';
  const backupDir = process.env.BACKUP_DIR?.trim();

  if (!dryRun && !confirm) {
    throw new Error('Para executar de verdade: CONFIRM=YES (e recomendado DRY_RUN=0).');
  }

  const uri = resolveMongodbUriForScripts();
  await mongoose.connect(uri, buildMongooseConnectOptions(uri));
  const db = mongoose.connection.db;
  if (!db) throw new Error('Sem db após connect');

  console.log(`Mongo: ${mongoUriForLog(uri)}`);
  console.log({
    dryRun,
    clearAll,
    sourceOnly,
    clearScraperRuns,
    clearMotorMirror,
    backupDir: backupDir || '(não)',
  });

  console.log('\n=== Contagens ANTES ===');
  console.log(await countCollections(db));

  await listManualEventSamples(db);

  const deleteFilter: Record<string, unknown> = clearAll
    ? {}
    : sourceOnly
      ? { source: { $in: sourceOnly } }
      : { source: { $in: ['sympla', 'instagram'] } };

  const toDelete = await db.collection(COLLECTION_EVENTS).countDocuments(deleteFilter);
  console.log(`\n[eventos] serão removidos: ${toDelete}`, clearAll ? '(TODOS)' : JSON.stringify(deleteFilter));

  const eventIdsToRemove = clearAll
    ? []
    : (
        await db.collection(COLLECTION_EVENTS).find(deleteFilter, { projection: { id: 1 } }).toArray()
      ).map((d) => String(d.id));

  const partFilter =
    clearAll || eventIdsToRemove.length === 0
      ? {}
      : { eventId: { $in: eventIdsToRemove } };

  const partsToDelete = clearAll
    ? await db.collection(COLLECTION_PARTICIPATIONS).countDocuments({})
    : eventIdsToRemove.length > 0
      ? await db.collection(COLLECTION_PARTICIPATIONS).countDocuments(partFilter)
      : 0;

  console.log(`[participações] serão removidas: ${partsToDelete}`);

  if (dryRun) {
    console.log('\nDRY_RUN=1 — nada foi apagado. Para aplicar: DRY_RUN=0 CONFIRM=YES …');
    await mongoose.disconnect();
    return;
  }

  if (backupDir && toDelete > 0) {
    await backupEvents(db, backupDir, deleteFilter);
  }

  const delEvents = await db.collection(COLLECTION_EVENTS).deleteMany(deleteFilter);
  console.log('[ok] events deleted:', delEvents.deletedCount);

  if (clearAll) {
    const delParts = await db.collection(COLLECTION_PARTICIPATIONS).deleteMany({});
    console.log('[ok] eventparticipations deleted:', delParts.deletedCount);
  } else if (eventIdsToRemove.length > 0) {
    const delParts = await db.collection(COLLECTION_PARTICIPATIONS).deleteMany(partFilter);
    console.log('[ok] eventparticipations deleted:', delParts.deletedCount);
  }

  if (clearMotorMirror) {
    const delMotor = await db.collection(COLLECTION_MOTOR_MIRROR).deleteMany({});
    console.log('[ok] motor (espelho) deleted:', delMotor.deletedCount);
  }

  if (clearScraperRuns) {
    const delRuns = await db.collection(COLLECTION_SCRAPER_RUNS).deleteMany({ source: 'sympla' });
    console.log('[ok] scraper_runs (sympla) deleted:', delRuns.deletedCount);
  }

  console.log('\n=== Contagens DEPOIS ===');
  console.log(await countCollections(db));

  console.log(`
Próximos passos:
  1) Reinicie o backend (limpa cache in-memory GET /events, TTL 45s).
  2) Coleta manual — escolha UMA:
     • GitHub: Actions → "Scrape Sympla → Mongo" → Run workflow
     • Local:  cd server && npm run collect:sympla
     • API:    POST /api/admin/motor/sympla/collect  (SYMPPLA_COLLECT_INLINE=true no servidor)
  3) Validar: GET /api/admin/events/by-city ↔ GET /api/events?citySlug=feira-de-santana-ba → campo "total"
     Aba Eventos "Todos" pode ser menor por filtros de UI (categoria, Rolando, closed no mapa).
`);

  await mongoose.disconnect();
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});