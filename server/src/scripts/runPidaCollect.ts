import { runPidaCollectBatch } from '../services/motor-pida/runPidaCollect';
import {
  finalizePidaScraperRunReport,
  resolvePidaScraperTrigger,
} from '../services/motor-pida/pidaScraperRunReport';

async function main(): Promise<void> {
  const startedAt = new Date().toISOString();
  const trigger = resolvePidaScraperTrigger(process.env);
  const ghEvent = process.env.GITHUB_EVENT_NAME?.trim() || '(none)';
  console.log(`[collect:pida] início trigger=${trigger} GITHUB_EVENT_NAME=${ghEvent}`);

  try {
    const batch = await runPidaCollectBatch(process.env);
    if (process.env.PIDA_DRY_RUN?.trim() !== '1') {
      await finalizePidaScraperRunReport(batch, startedAt, process.env);
    }
  } catch (err: unknown) {
    console.error('[collect:pida] erro:', err);
    process.exitCode = 1;
  }
}

main()
  .then(() => {
    process.exit(process.exitCode ?? 0);
  })
  .catch((err: unknown) => {
    console.error('[collect:pida] falha fatal:', err);
    process.exit(1);
  });