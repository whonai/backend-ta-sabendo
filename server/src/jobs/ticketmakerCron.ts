import { runTicketmakerCollectBatch, type TicketmakerCollectSummary } from '../services/motor-ticketmaker/runTicketmakerCollect';
import { ticketmakerCollectFilteredOutTotal } from '../services/motor-ticketmaker/ticketmakerCollectDiscard';
import {
  finalizeTicketmakerScraperRunReport,
  resolveTicketmakerScraperTrigger,
} from '../services/motor-ticketmaker/ticketmakerScraperRunReport';

export type TicketmakerCronResult = TicketmakerCollectSummary & {
  fatal: boolean;
};

function shouldFatalExit(summary: TicketmakerCollectSummary, fatalError: boolean): boolean {
  if (fatalError) return true;
  if (summary.discovered === 0 && summary.fetched === 0 && summary.errors > 0) return true;
  return false;
}

export async function runTicketmakerIngestJob(
  env: NodeJS.ProcessEnv = process.env
): Promise<TicketmakerCronResult> {
  const startedAt = new Date().toISOString();
  const trigger = resolveTicketmakerScraperTrigger(env);
  console.log(`[collect:ticketmaker] início trigger=${trigger}`);

  let fatalError = false;
  try {
    const summary = await runTicketmakerCollectBatch({ env });
    const result: TicketmakerCronResult = {
      ...summary,
      fatal: shouldFatalExit(summary, fatalError),
    };

    const filteredOut = ticketmakerCollectFilteredOutTotal(summary.discard);
    console.log(
      `[collect:ticketmaker] status=${summary.status} partial=${summary.partial} durationMs=${summary.durationMs} ` +
        `discovered=${summary.discovered} skippedUnchanged=${summary.skippedUnchanged} fetched=${summary.fetched} ` +
        `created=${summary.created} updated=${summary.updated} errors=${summary.errors} ` +
        `accepted=${summary.accepted} skipped=${summary.skipped} filteredOut=${filteredOut} ` +
        `discard=${JSON.stringify(summary.discard)}`
    );

    if (env.TICKETMAKER_DRY_RUN?.trim() !== '1') {
      await finalizeTicketmakerScraperRunReport(summary, startedAt, env);
    }

    return result;
  } catch (err: unknown) {
    fatalError = true;
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[collect:ticketmaker] falha fatal: ${message}`);
    throw err;
  }
}