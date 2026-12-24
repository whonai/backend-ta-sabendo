import { runMeuBilheteCollectBatch } from '../services/motor-meubilhete/runMeuBilheteCollect';
import {
  finalizeMeuBilheteScraperRunReport,
  resolveMeuBilheteScraperTrigger,
} from '../services/motor-meubilhete/meuBilheteScraperRunReport';

async function main(): Promise<void> {
  const startedAt = new Date().toISOString();
  const trigger = resolveMeuBilheteScraperTrigger(process.env);
  const ghEvent = process.env.GITHUB_EVENT_NAME?.trim() || '(none)';
  console.log(`[collect:meubilhete] início trigger=${trigger} GITHUB_EVENT_NAME=${ghEvent}`);

  try {
    const batch = await runMeuBilheteCollectBatch(process.env);
    if (process.env.MEUBILHETE_DRY_RUN?.trim() !== '1') {
      await finalizeMeuBilheteScraperRunReport(batch, startedAt, process.env);
    }
  } catch (err: unknown) {
    console.error('[collect:meubilhete] erro:', err);
    process.exitCode = 1;
  }
}

main()
  .then(() => {
    process.exit(process.exitCode ?? 0);
  })
  .catch((err: unknown) => {
    console.error('[collect:meubilhete] falha fatal:', err);
    process.exit(1);
  });