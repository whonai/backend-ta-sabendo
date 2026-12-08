import { runSescCollectBatch } from '../services/motor-sesc/runSescCollect';
import {
  finalizeSescScraperRunReport,
  resolveSescScraperTrigger,
} from '../services/motor-sesc/sescScraperRunReport';

async function main(): Promise<void> {
  const startedAt = new Date().toISOString();
  const trigger = resolveSescScraperTrigger(process.env);
  const ghEvent = process.env.GITHUB_EVENT_NAME?.trim() || '(none)';
  const ufScope = process.env.UF?.trim() || process.env.SESC_UF?.trim() || 'todas';
  console.log(
    `[collect:sesc] início trigger=${trigger} GITHUB_EVENT_NAME=${ghEvent} UF=${ufScope}`
  );

  try {
    const batch = await runSescCollectBatch(process.env);
    await finalizeSescScraperRunReport(batch, startedAt, process.env);
  } catch (err: unknown) {
    console.error('[collect:sesc] erro:', err);
    process.exitCode = 1;
  }
}

main()
  .then(() => {
    process.exit(process.exitCode ?? 0);
  })
  .catch((err: unknown) => {
    console.error('[collect:sesc] falha fatal:', err);
    process.exit(1);
  });