import { invalidatePublicEventsListCache } from '../events/publicEventsListCache';
import {
  ingestCollectWindow,
  isEventDateInIngestCollectRange,
} from '../events/ingestCollectHorizon';
import { touchClickFeiraMongoLastSeen } from './clickfeiraMongoDetailCache';
import { collectClickFeiraEvents } from './collectClickFeiraEvents';
import { mapClickFeiraEventToEventDraft } from './mapClickFeiraEventToEventDoc';
import {
  upsertClickFeiraEventsToMongo,
  type ClickFeiraMongoUpsertResult,
} from './upsertClickFeiraEvents';

export type ClickFeiraCollectSummary = {
  fromYmd: string;
  toYmd: string;
  listed: number;
  listedFeira: number;
  listedBahia: number;
  skipDuplicadoSalvador: number;
  fetched: number;
  accepted: number;
  skipped: number;
  errors: number;
  mongo: ClickFeiraMongoUpsertResult;
};

export async function runClickFeiraCollectBatch(
  env: NodeJS.ProcessEnv = process.env
): Promise<ClickFeiraCollectSummary> {
  const window = ingestCollectWindow();
  console.log(
    `[collect:clickfeira] Feira de Santana filtro datas America/Bahia >= ${window.fromYmd} e <= ${window.toYmd} (45d)`
  );

  const nowIso = new Date().toISOString();
  let listed = 0;
  let listedFeira = 0;
  let listedBahia = 0;
  let skipDuplicadoSalvador = 0;
  let fetched = 0;
  let accepted = 0;
  let skipped = 0;
  let errors = 0;
  const drafts: Record<string, unknown>[] = [];

  const dryRun = env.CLICKFEIRA_DRY_RUN?.trim() === '1';

  try {
    const collected = await collectClickFeiraEvents({ dryRun, env });
    listed = collected.listed;
    listedFeira = collected.listedFeira;
    listedBahia = collected.listedBahia;
    skipDuplicadoSalvador = collected.skipDuplicadoSalvador;
    fetched = collected.events.length;
    errors = collected.detailErrors;

    if (
      collected.discardedBateVolta > 0 ||
      collected.discardedForaFeira > 0 ||
      collected.skipDuplicadoSalvador > 0
    ) {
      console.log(
        `[collect:clickfeira] descartes listagem: bate-volta=${collected.discardedBateVolta} foraFeira=${collected.discardedForaFeira} skipDuplicadoSalvador=${collected.skipDuplicadoSalvador} data=${collected.discardedDate}`
      );
    }
    if (collected.listedBahia > 0) {
      console.log(`[collect:clickfeira] listagem BA (Salvador/outras): ${collected.listedBahia}`);
    }
    if (collected.detailSkippedComplete > 0) {
      console.log(
        `[collect:clickfeira] detail-cache: ${collected.detailSkippedComplete} evento(s) completo(s) no Mongo — sem fetch de detalhe`
      );
    }

    for (const event of collected.events) {
      if (!isEventDateInIngestCollectRange(event.date, window)) {
        skipped += 1;
        continue;
      }

      try {
        const mapped = await mapClickFeiraEventToEventDraft(event, nowIso);
        if (mapped.outcome === 'skipped') {
          skipped += 1;
          if (mapped.skipReason) {
            console.warn(`[collect:clickfeira] skip ${event.externalId}: ${mapped.skipReason}`);
          }
          continue;
        }
        accepted += 1;
        drafts.push(mapped.draft);
      } catch (err: unknown) {
        errors += 1;
        skipped += 1;
        const message = err instanceof Error ? err.message : String(err);
        console.warn(`[collect:clickfeira] erro ao mapear ${event.externalId}: ${message}`);
      }
    }

    if (dryRun) {
      console.log(`[collect:clickfeira] DRY_RUN=1 — ${drafts.length} rascunho(s):`);
      console.log(JSON.stringify(drafts, null, 2));
      return {
        fromYmd: window.fromYmd,
        toYmd: window.toYmd,
        listed,
        listedFeira,
        listedBahia,
        skipDuplicadoSalvador,
        fetched,
        accepted,
        skipped,
        errors,
        mongo: {
          upserted: 0,
          modified: 0,
          matched: 0,
          savedPublished: 0,
          savedPendingLocation: 0,
          skipped: 0,
        },
      };
    }

    const mongo =
      drafts.length > 0
        ? await upsertClickFeiraEventsToMongo(drafts)
        : {
            upserted: 0,
            modified: 0,
            matched: 0,
            savedPublished: 0,
            savedPendingLocation: 0,
            skipped: 0,
          };

    if (collected.touchedCompleteExternalIds.length > 0) {
      const touch = await touchClickFeiraMongoLastSeen(collected.touchedCompleteExternalIds, {
        nowIso,
      });
      mongo.modified += touch.modified;
    }

    console.log(
      `[collect:clickfeira] listados=${listed} feiraListagem=${listedFeira} bahiaListagem=${listedBahia} skipDuplicadoSalvador=${skipDuplicadoSalvador} fetched=${fetched} accepted=${accepted} skipped=${skipped} errors=${errors}`
    );
    console.log(
      `[collect:clickfeira] upsert=${mongo.upserted} modified=${mongo.modified} published=${mongo.savedPublished}`
    );

    return {
      fromYmd: window.fromYmd,
      toYmd: window.toYmd,
      listed,
      listedFeira,
      listedBahia,
      skipDuplicadoSalvador,
      fetched,
      accepted,
      skipped,
      errors,
      mongo,
    };
  } finally {
    invalidatePublicEventsListCache();
  }
}