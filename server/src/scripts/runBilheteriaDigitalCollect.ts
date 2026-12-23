import { runBilheteriaDigitalCollectBatch } from '../services/motor-bilheteria-digital/runBilheteriaDigitalCollect';
import {
  finalizeBilheteriaDigitalScraperRunReport,
  resolveBilheteriaDigitalScraperTrigger,
} from '../services/motor-bilheteria-digital/bilheteriaDigitalScraperRunReport';

async function main(): Promise<void> {
  const startedAt = new Date().toISOString();
  const trigger = resolveBilheteriaDigitalScraperTrigger(process.env);
  const ghEvent = process.env.GITHUB_EVENT_NAME?.trim() || '(none)';
  console.log(
    `[collect:bilheteria_digital] início trigger=${trigger} GITHUB_EVENT_NAME=${ghEvent}`
  );

  try {
    const batch = await runBilheteriaDigitalCollectBatch(process.env);
    if (process.env.BILHETERIA_DIGITAL_DRY_RUN?.trim() !== '1') {
      await finalizeBilheteriaDigitalScraperRunReport(batch, startedAt, process.env);
    }
  } catch (err: unknown) {
    console.error('[collect:bilheteria_digital] erro:', err);
    process.exitCode = 1;
  }
}

main()
  .then(() => {
    process.exit(process.exitCode ?? 0);
  })
  .catch((err: unknown) => {
    console.error('[collect:bilheteria_digital] falha fatal:', err);
    process.exit(1);
  });