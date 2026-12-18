/**
 * Busca read-only na coleção events (regex no título/local) — não imprime URI.
 * Uso: npx ts-node --transpile-only src/scripts/diagnoseEventsByTitle.ts "preciosa"
 */
import {
  buildEventTitleSearchFilter,
  mapMongoEventToDiagnosticRow,
} from '../services/events/eventDiagnosticSearch';
import { connectMongoForScript, disconnectMongoForScript } from './mongoScriptConnect';

async function main(): Promise<void> {
  const query = process.argv.slice(2).join(' ').trim();
  if (!query) {
    console.error('Uso: diagnoseEventsByTitle.ts <texto>');
    process.exit(1);
  }

  await connectMongoForScript();
  const filter = buildEventTitleSearchFilter(query);
  const col = (await import('mongoose')).default.connection.collection('events');
  const rows = await col
    .find(filter)
    .sort({ updatedAt: -1 })
    .limit(25)
    .toArray();

  console.log(JSON.stringify({ query, count: rows.length, items: rows.map((r) => mapMongoEventToDiagnosticRow(r as Record<string, unknown>)) }, null, 2));
  await disconnectMongoForScript();
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});