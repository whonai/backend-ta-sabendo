import { runShotgunCollectBatch } from '../services/motor-shotgun/runShotgunCollect';
import {
  finalizeShotgunScraperRunReport,
  resolveShotgunScraperTrigger,
} from '../services/motor-shotgun/shotgunScraperRunReport';

async function main(): Promise<void> {
  const startedAt = new Date().toISOString();
  const trigger = resolveShotgunScraperTrigger(process.env);
  const ghEvent = process.env.GITHUB_EVENT_NAME?.trim() || '(none)';
  console.log(`[collect:shotgun] início trigger=${trigger} GITHUB_EVENT_NAME=${ghEvent}`);

  try {
    const batch = await runShotgunCollectBatch(process.env);
    if (process.env.SHOTGUN_DRY_RUN?.trim() !== '1') {
      await finalizeShotgunScraperRunReport(batch, startedAt, process.env);
    }
  } catch (err: unknown) {
    console.error('[collect:shotgun] erro:', err);
    process.exitCode = 1;
  }
}

main()
  .then(() => {
    process.exit(process.exitCode ?? 0);
  })
  .catch((err: unknown) => {
    console.error('[collect:shotgun] falha fatal:', err);
    process.exit(1);
  });