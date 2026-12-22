import { runTicketmakerIngestJob } from '../jobs/ticketmakerCron';
import { ticketmakerCollectFilteredOutTotal } from '../services/motor-ticketmaker/ticketmakerCollectDiscard';

function readArg(name: string): string | undefined {
  const prefix = `--${name}=`;
  const hit = process.argv.find((arg) => arg.startsWith(prefix));
  return hit ? hit.slice(prefix.length).trim() : undefined;
}

function hasFlag(name: string): boolean {
  return process.argv.includes(`--${name}`);
}

async function main(): Promise<void> {
  const limitRaw = readArg('limit');
  const concurrencyRaw = readArg('concurrency');
  if (limitRaw) process.env.TICKETMAKER_LIMIT = limitRaw;
  if (concurrencyRaw) process.env.TICKETMAKER_CONCURRENCY = concurrencyRaw;
  if (hasFlag('dry-run')) process.env.TICKETMAKER_DRY_RUN = '1';

  const simulateBadUrl = hasFlag('simulate-bad-url');
  if (simulateBadUrl) {
    process.env.TICKETMAKER_SIMULATE_BAD_URL = '1';
  }

  try {
    const result = await runTicketmakerIngestJob(process.env);
    const payload = {
      status: result.status,
      durationMs: result.durationMs,
      discovered: result.discovered,
      skippedUnchanged: result.skippedUnchanged,
      fetched: result.fetched,
      created: result.created,
      updated: result.updated,
      errors: result.errors,
      partial: result.partial,
      accepted: result.accepted,
      skipped: result.skipped,
      discard: result.discard,
      filteredOut: ticketmakerCollectFilteredOutTotal(result.discard),
    };
    console.log(JSON.stringify(payload));

    if (result.fatal) {
      process.exitCode = 1;
    }
  } catch (err: unknown) {
    console.error('[collect:ticketmaker] erro:', err);
    process.exitCode = 1;
  }
}

main()
  .then(() => {
    process.exit(process.exitCode ?? 0);
  })
  .catch((err: unknown) => {
    console.error('[collect:ticketmaker] falha fatal:', err);
    process.exit(1);
  });