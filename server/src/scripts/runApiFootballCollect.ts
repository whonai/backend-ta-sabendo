import { runApiFootballCollectBatch } from '../services/motor-football/runApiFootballCollect';
import {
  finalizeApiFootballScraperRunReport,
  resolveApiFootballScraperTrigger,
} from '../services/motor-football/footballScraperRunReport';

async function main(): Promise<void> {
  const startedAt = new Date().toISOString();
  const trigger = resolveApiFootballScraperTrigger(process.env);
  const ghEvent = process.env.GITHUB_EVENT_NAME?.trim() || '(none)';
  console.log(`[collect:football] início trigger=${trigger} GITHUB_EVENT_NAME=${ghEvent}`);

  try {
    const batch = await runApiFootballCollectBatch(process.env);
    await finalizeApiFootballScraperRunReport(batch, startedAt, process.env);
  } catch (err: unknown) {
    console.error('[collect:football] erro:', err);
    process.exitCode = 1;
  }
}

main()
  .then(() => {
    process.exit(process.exitCode ?? 0);
  })
  .catch((err: unknown) => {
    console.error('[collect:football] falha fatal:', err);
    process.exit(1);
  });