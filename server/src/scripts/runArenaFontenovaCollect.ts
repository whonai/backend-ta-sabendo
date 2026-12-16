import { runArenaFontenovaCollectBatch } from '../services/motor-arena-fontenova/runArenaFontenovaCollect';
import {
  finalizeArenaFontenovaScraperRunReport,
  resolveArenaFontenovaScraperTrigger,
} from '../services/motor-arena-fontenova/arenaFontenovaScraperRunReport';

async function main(): Promise<void> {
  const startedAt = new Date().toISOString();
  const trigger = resolveArenaFontenovaScraperTrigger(process.env);
  const ghEvent = process.env.GITHUB_EVENT_NAME?.trim() || '(none)';
  console.log(
    `[collect:arena-fontenova] início trigger=${trigger} GITHUB_EVENT_NAME=${ghEvent}`
  );

  try {
    const batch = await runArenaFontenovaCollectBatch(process.env);
    if (process.env.ARENA_FONTENOVA_DRY_RUN?.trim() !== '1') {
      await finalizeArenaFontenovaScraperRunReport(batch, startedAt, process.env);
    }
  } catch (err: unknown) {
    console.error('[collect:arena-fontenova] erro:', err);
    process.exitCode = 1;
  }
}

main()
  .then(() => {
    process.exit(process.exitCode ?? 0);
  })
  .catch((err: unknown) => {
    console.error('[collect:arena-fontenova] falha fatal:', err);
    process.exit(1);
  });