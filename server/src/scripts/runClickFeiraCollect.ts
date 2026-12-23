import { runClickFeiraCollectBatch } from '../services/motor-clickfeira/runClickFeiraCollect';
import {
  finalizeClickFeiraScraperRunReport,
  resolveClickFeiraScraperTrigger,
} from '../services/motor-clickfeira/clickfeiraScraperRunReport';

async function main(): Promise<void> {
  const startedAt = new Date().toISOString();
  const trigger = resolveClickFeiraScraperTrigger(process.env);
  const ghEvent = process.env.GITHUB_EVENT_NAME?.trim() || '(none)';
  console.log(`[collect:clickfeira] início trigger=${trigger} GITHUB_EVENT_NAME=${ghEvent}`);

  try {
    const batch = await runClickFeiraCollectBatch(process.env);
    if (process.env.CLICKFEIRA_DRY_RUN?.trim() !== '1') {
      await finalizeClickFeiraScraperRunReport(batch, startedAt, process.env);
    }
  } catch (err: unknown) {
    console.error('[collect:clickfeira] erro:', err);
    process.exitCode = 1;
  }
}

main()
  .then(() => {
    process.exit(process.exitCode ?? 0);
  })
  .catch((err: unknown) => {
    console.error('[collect:clickfeira] falha fatal:', err);
    process.exit(1);
  });