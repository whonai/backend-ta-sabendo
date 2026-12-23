import { runIngresseCollectBatch } from '../services/motor-ingresse/runIngresseCollect';
import {
  finalizeIngresseScraperRunReport,
  resolveIngresseScraperTrigger,
} from '../services/motor-ingresse/ingresseScraperRunReport';

async function main(): Promise<void> {
  const startedAt = new Date().toISOString();
  const trigger = resolveIngresseScraperTrigger(process.env);
  const ghEvent = process.env.GITHUB_EVENT_NAME?.trim() || '(none)';
  console.log(`[collect:ingresse] início trigger=${trigger} GITHUB_EVENT_NAME=${ghEvent}`);

  try {
    const batch = await runIngresseCollectBatch(process.env);
    if (process.env.INGRESSE_DRY_RUN?.trim() !== '1') {
      await finalizeIngresseScraperRunReport(batch, startedAt, process.env);
    }
  } catch (err: unknown) {
    console.error('[collect:ingresse] erro:', err);
    process.exitCode = 1;
  }
}

main()
  .then(() => {
    process.exit(process.exitCode ?? 0);
  })
  .catch((err: unknown) => {
    console.error('[collect:ingresse] falha fatal:', err);
    process.exit(1);
  });