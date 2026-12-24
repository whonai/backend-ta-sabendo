/**
 * Re-geocodifica eventos com pin inválido (pending, [0,0], fora da Bahia/região).
 *
 * Uso (na pasta server):
 *   npm run migrate:invalid-event-geo
 *   npm run migrate:invalid-event-geo -- --dry-run --limit=30
 *   npm run migrate:invalid-event-geo -- --city-slug=feira-de-santana-ba
 *   npm run migrate:invalid-event-geo -- --city-slug=salvador-ba --dry-run
 *   npm run migrate:invalid-event-geo -- --include-sympla  (inclui Sympla no escopo)
 */
import mongoose from 'mongoose';
import {
  DEFAULT_REPROCESS_EXCLUDE_SOURCES,
  DEFAULT_REPROCESS_INVALID_GEO_CITY_SLUG,
  reprocessInvalidEventGeo,
} from '../services/events/reprocessInvalidEventGeo';
import {
  connectMongoForScript,
  disconnectMongoForScript,
} from './mongoScriptConnect';

const LOG_PREFIX = '[migrate:invalid-event-geo]';

function log(message: string): void {
  const ts = new Date().toISOString().slice(11, 19);
  console.log(`${LOG_PREFIX} ${ts} ${message}`);
}

function parseCliFlag(name: string): string | undefined {
  const hit = process.argv.find((a) => a === `--${name}` || a.startsWith(`--${name}=`));
  if (!hit) return undefined;
  if (hit.includes('=')) return hit.split('=').slice(1).join('=');
  const idx = process.argv.indexOf(hit);
  return process.argv[idx + 1];
}

function assertSupportedNode(): void {
  const major = Number(process.versions.node.split('.')[0]);
  const minor = Number(process.versions.node.split('.')[1] ?? 0);
  if (major < 20 || (major === 20 && minor < 19)) {
    log(
      `Node ${process.versions.node} — prefira >= 20.19 (nvm install 20 && nvm use 20).`
    );
  }
}

async function main(): Promise<void> {
  assertSupportedNode();

  const limitRaw = parseCliFlag('limit');
  const limit = limitRaw ? Number(limitRaw) : undefined;
  const dryRun = process.argv.includes('--dry-run');
  const citySlugRaw = parseCliFlag('city-slug');
  const citySlug =
    citySlugRaw?.trim() ||
    (process.argv.includes('--all-cities') ? undefined : DEFAULT_REPROCESS_INVALID_GEO_CITY_SLUG);
  const includeSympla = process.argv.includes('--include-sympla');
  const excludeSources = includeSympla ? [] : [...DEFAULT_REPROCESS_EXCLUDE_SOURCES];

  log('Iniciando…');
  log('Conectando ao Mongo (dbName = MONGODB_DB ou ta_rolando)…');

  try {
    await connectMongoForScript();
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`${LOG_PREFIX} Falha ao conectar: ${message}`);
    process.exit(1);
  }

  const dbName = mongoose.connection.name;
  log(`Mongo conectado. database="${dbName}"`);

  if (dbName === 'test') {
    log(
      'AVISO: caiu no database "test" — defina MONGODB_DB=ta_rolando no .env ou use URI com /ta_rolando'
    );
  }

  try {
    const result = await reprocessInvalidEventGeo({
      limit,
      dryRun,
      citySlug,
      excludeSources,
      log,
    });
    log(`scanned=${result.scanned} candidates=${result.candidates}`);
    log(
      `geocoded=${result.geocoded} stillPending=${result.stillPending} failed=${result.failed} dryRun=${result.dryRun}`
    );
    log(
      `totalEvents before=${result.totalEventsBefore} after=${result.totalEventsAfter}`
    );
    for (const row of result.samples) {
      log(`  · ${row.id} | ${row.venueName} | ${row.before} → ${row.after} (${row.outcome})`);
    }
    process.exit(result.failed > 0 && result.geocoded === 0 ? 1 : 0);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`${LOG_PREFIX} Erro fatal: ${message}`);
    process.exit(1);
  } finally {
    log('Desconectando Mongo…');
    await disconnectMongoForScript();
    log('Encerrado.');
  }
}

void main();