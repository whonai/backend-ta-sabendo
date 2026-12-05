import { connectDb, disconnectDb } from '../db';
import { runSymplaMotorCollect } from '../services/motor/runSymplaMotorCollect';
import { loadSymplaMotorPackage } from '../services/motor/symplaMotorEventTypes';

async function main(): Promise<void> {
  const { resolveCitySlugFromEnvOrArgv, resolveMaxEventPagesFromEnv } =
    await loadSymplaMotorPackage();
  const citySlug = resolveCitySlugFromEnvOrArgv();
  const maxEventPages = resolveMaxEventPagesFromEnv();

  await connectDb(5, { quiet: true, skipBootMaintenance: true });
  try {
    console.log(`[collect:sympla] cidade=${citySlug} maxEventPages=${maxEventPages}`);
    const result = await runSymplaMotorCollect({ citySlug, maxEventPages });
    console.log(
      `[collect:sympla] links=${result.eventLinksFound} salvos=${result.eventsScraped} events.upsert=${result.mongo.upserted} modified=${result.mongo.modified}`
    );
    console.log(`[collect:sympla] arquivo=${result.outputFile}`);
  } finally {
    await disconnectDb();
  }
}

main()
  .then(() => {
    process.exit(0);
  })
  .catch((err: unknown) => {
    console.error('[collect:sympla] erro:', err);
    void disconnectDb().finally(() => process.exit(1));
  });