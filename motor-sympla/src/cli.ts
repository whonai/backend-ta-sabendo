#!/usr/bin/env node
import { describeSymplaTierBatch, resolveCitySlugsForTier } from './cities.js';
import {
  crawlSymplaCity,
  resolveCitySlugFromEnvOrArgv,
  resolveMaxEventPagesFromEnv,
} from './crawlSymplaCity.js';
import { jitterSleep, SYMPLA_CITY_SWITCH_DELAY_MS } from './symplaCrawlDelays.js';

async function main(): Promise<void> {
  const tierCities = resolveCitySlugsForTier();
  const citySlugs = tierCities ?? [resolveCitySlugFromEnvOrArgv()];
  const maxEventPages = resolveMaxEventPagesFromEnv();
  const tierBatch = describeSymplaTierBatch();
  if (tierBatch) {
    console.log(`[motor-sympla] ${tierBatch}`);
  }

  console.log(
    `[motor-sympla] Coletando Sympla — ${citySlugs.length} cidade(s), máx. ${maxEventPages} eventos/cidade`
  );

  let circuitBreakerTripped = false;

  for (let index = 0; index < citySlugs.length; index += 1) {
    const citySlug = citySlugs[index]!;
    if (index > 0) {
      await jitterSleep(SYMPLA_CITY_SWITCH_DELAY_MS);
    }

    console.log(`[motor-sympla] → ${citySlug}`);
    const result = await crawlSymplaCity({ citySlug, maxEventPages });

    const quarantined = result.quarantined ?? [];
    if (process.env.MONGODB_URI?.trim() && (result.events.length > 0 || quarantined.length > 0)) {
      const { upsertSymplaEventsToMongo } = await import('./saveSymplaEventsMongo.js');
      const mongo = await upsertSymplaEventsToMongo(result.events, { quarantined });
      console.log(
        `[motor-sympla] Mongo (${citySlug}): published=${mongo.savedPublished} filtered_out=${mongo.savedFilteredOut} upsert=${mongo.upserted} modified=${mongo.modified}`
      );
      for (const q of quarantined) {
        console.log(`[motor-sympla]   · quarentena: ${q.event.title} (${q.filterReason})`);
      }
    }

    const filterLabel =
      result.filterFromYmd && result.filterToYmd
        ? `filtro data ${result.filterFromYmd} → ${result.filterToYmd}`
        : 'sem filtro env (curadoria padrão ativa)';
    console.log(`[motor-sympla] ${filterLabel}`);
    const skippedFresh = result.eventPagesSkippedFreshMongo ?? 0;
    console.log(
      `[motor-sympla] Listagem: ${result.eventLinksFound} links | Lidos: ${result.eventsParsed ?? 0} | Salvos: ${result.eventsScraped} | Ignorados: ${result.eventsSkippedFilter ?? 0}${skippedFresh > 0 ? ` | Pulados Mongo <24h: ${skippedFresh}` : ''}`
    );
    console.log(`[motor-sympla] Arquivo: ${result.outputFile}`);

    if (result.circuitBreakerTripped) {
      circuitBreakerTripped = true;
      console.warn(`[motor-sympla] Circuit breaker — interrompendo fila de cidades após ${citySlug}.`);
      break;
    }
  }

  if (circuitBreakerTripped) {
    process.exitCode = 2;
  }
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error(`[motor-sympla] Falha: ${message}`);
  process.exitCode = 1;
});