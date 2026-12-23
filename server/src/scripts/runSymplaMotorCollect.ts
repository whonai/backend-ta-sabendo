import { connectMongoForScript, disconnectMongoForScript } from './mongoScriptConnect';
import { runSymplaMotorCollectBatch } from '../services/motor/runSymplaMotorCollect';
import {
  finalizeSymplaScraperRunReport,
  resolveSymplaScraperTrigger,
} from '../services/motor/symplaScraperRunReport';

async function main(): Promise<void> {
  const startedAt = new Date().toISOString();
  const trigger = resolveSymplaScraperTrigger(process.env);
  const ghEvent = process.env.GITHUB_EVENT_NAME?.trim() || '(none)';
  console.log(`[collect:sympla] relatorio trigger=${trigger} GITHUB_EVENT_NAME=${ghEvent}`);
  await connectMongoForScript();
  try {
    const batch = await runSymplaMotorCollectBatch(process.env);

    console.log(
      `[collect:sympla] ${batch.citySlugs.length} cidade(s) planejada(s), maxEventPages=${batch.maxEventPages}, ` +
        `maxRequestsPerCrawl=${batch.maxRequestsPerCrawl}, maxRequestsPerCity=${batch.maxRequestsPerCity}`
    );
    console.log(
      `[collect:sympla] ok=${batch.citiesSucceeded} falhas=${batch.citiesFailed} circuitBreaker=${batch.circuitBreakerStopped}`
    );

    for (const result of batch.results) {
      console.log(
        `[collect:sympla] ${result.citySlug} links=${result.eventLinksFound} salvos=${result.eventsScraped} ` +
          `mongo upsert=${result.mongo.upserted} modified=${result.mongo.modified} ` +
          `skippedFilter=${result.eventsSkippedFilter ?? 0} skippedFreshMongo=${result.eventPagesSkippedFreshMongo ?? 0}`
      );
      console.log(`[collect:sympla] arquivo=${result.outputFile}`);
      if (result.circuitBreakerTripped) {
        console.warn(`[collect:sympla] circuit breaker após ${result.citySlug}`);
      }
    }

    await finalizeSymplaScraperRunReport(batch, startedAt, process.env);

    if (batch.circuitBreakerStopped) {
      process.exitCode = 2;
    }
  } finally {
    await disconnectMongoForScript();
  }
}

main()
  .then(() => {
    process.exit(process.exitCode ?? 0);
  })
  .catch((err: unknown) => {
    console.error('[collect:sympla] erro:', err);
    void disconnectMongoForScript().finally(() => process.exit(1));
  });