#!/usr/bin/env node
import {
  crawlSymplaCity,
  resolveCitySlugFromEnvOrArgv,
  resolveMaxEventPagesFromEnv,
} from './crawlSymplaCity.js';

async function main(): Promise<void> {
  const citySlug = resolveCitySlugFromEnvOrArgv();
  const maxEventPages = resolveMaxEventPagesFromEnv();

  console.log(`[motor-sympla] Coletando Sympla — cidade: ${citySlug} (máx. ${maxEventPages} eventos)`);
  const result = await crawlSymplaCity({ citySlug, maxEventPages });

  if (process.env.MONGODB_URI?.trim() && result.events.length > 0) {
    const { upsertSymplaEventsToMongo } = await import('./saveSymplaEventsMongo.js');
    const mongo = await upsertSymplaEventsToMongo(result.events);
    console.log(
      `[motor-sympla] Mongo events: upsert=${mongo.upserted} modified=${mongo.modified}`
    );
  }

  const filterLabel =
    result.filterFromYmd && result.filterToYmd
      ? `filtro data ${result.filterFromYmd} → ${result.filterToYmd}`
      : 'sem filtro (padrão)';
  console.log(`[motor-sympla] ${filterLabel}`);
  console.log(
    `[motor-sympla] Listagem: ${result.eventLinksFound} links | Lidos: ${result.eventsParsed ?? 0} | Salvos: ${result.eventsScraped} | Ignorados: ${result.eventsSkippedFilter ?? 0}`
  );
  console.log(`[motor-sympla] Arquivo: ${result.outputFile}`);
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error(`[motor-sympla] Falha: ${message}`);
  process.exitCode = 1;
});