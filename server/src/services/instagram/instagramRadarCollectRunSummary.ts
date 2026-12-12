import type { FlyerPersistItemLog } from '../events/flyerPersistStructuredLog';
import type { InstagramRadarCollectPipelineResult } from './runInstagramRadarCollectPipeline';
import type { InstagramRadarOverrideUrlsBatchResult } from './instagramRadarOverrideUrlsRunner';

export type InstagramRadarCollectConsolidatedTotals = {
  urlsProcessadas: number;
  imagensOuFramesProcessados: number;
  autoPublicados: number;
  pendentes: number;
  atualizados: number;
  puladosDuplicados: number;
  descartados: number;
  erros: number;
};

function tallyItemLogs(logs: FlyerPersistItemLog[]): Pick<
  InstagramRadarCollectConsolidatedTotals,
  'autoPublicados' | 'pendentes' | 'atualizados' | 'puladosDuplicados' | 'descartados' | 'erros'
> {
  let autoPublicados = 0;
  let pendentes = 0;
  let atualizados = 0;
  let puladosDuplicados = 0;
  let descartados = 0;
  let erros = 0;
  for (const log of logs) {
    if (log.action === 'AUTO_PUBLICADO') autoPublicados += 1;
    else if (log.action === 'PENDENTE') pendentes += 1;
    else if (log.action === 'ATUALIZADO') atualizados += 1;
    else if (log.action === 'PULADO_DUPLICADO') puladosDuplicados += 1;
    else if (log.action === 'DESCARTADO') descartados += 1;
    else if (log.action === 'ERRO') erros += 1;
  }
  return { autoPublicados, pendentes, atualizados, puladosDuplicados, descartados, erros };
}

export function consolidateOverrideUrlBatch(
  batch: InstagramRadarOverrideUrlsBatchResult
): InstagramRadarCollectConsolidatedTotals {
  let imagensOuFramesProcessados = 0;
  const allLogs: FlyerPersistItemLog[] = [...batch.itemLogs];

  for (const item of batch.items) {
    if (item.status === 'done') {
      imagensOuFramesProcessados += item.ingest.imagesProcessed ?? 0;
    }
  }

  const tallies = tallyItemLogs(allLogs);
  return {
    urlsProcessadas: batch.urlsProcessed,
    imagensOuFramesProcessados,
    ...tallies,
  };
}

function formatShortItemList(logs: FlyerPersistItemLog[], action: FlyerPersistItemLog['action'], limit = 8): string {
  const picked = logs.filter((l) => l.action === action).slice(0, limit);
  if (picked.length === 0) return '—';
  return picked
    .map((l) => {
      const title = String(l.title ?? '—').slice(0, 40);
      const id = l.eventId ? ` id=${l.eventId}` : '';
      return `${title}${id}`;
    })
    .join('; ');
}

export function logInstagramRadarCollectFinalSummary(
  pipeline: InstagramRadarCollectPipelineResult
): void {
  const { batch, overrideUrls, urlQueue, metrics, durationMs } = pipeline;
  const profileEvents = batch.results.reduce((n, r) => n + r.eventsCreated, 0);

  // eslint-disable-next-line no-console
  console.log(
    `[Instagram][Radar] ═══ RESUMO FINAL (${durationMs}ms) ═══` +
      ` perfis=${batch.results.length} eventos_perfil=${profileEvents}` +
      ` | métricas: coletados=${metrics.totalCollected} já_banco=${metrics.alreadyInDb} pending=${metrics.pendingCreated}`
  );

  if (overrideUrls && overrideUrls.urlsRequested > 0) {
    const totals = consolidateOverrideUrlBatch(overrideUrls);
    // eslint-disable-next-line no-console
    console.log(
      `[Instagram][Radar][OverrideUrls] urls=${totals.urlsProcessadas}/${overrideUrls.urlsRequested}` +
        ` imagens=${totals.imagensOuFramesProcessados}` +
        ` auto_publicado=${totals.autoPublicados} pendente=${totals.pendentes} atualizado=${totals.atualizados}` +
        ` pulado_duplicado=${totals.puladosDuplicados} descartado=${totals.descartados} erro=${totals.erros}` +
        ` (inválidas=${overrideUrls.urlsInvalid} falha_url=${overrideUrls.urlsFailed})`
    );
    // eslint-disable-next-line no-console
    console.log(
      `[Instagram][Radar][OverrideUrls] amostra auto_publicado: ${formatShortItemList(overrideUrls.itemLogs, 'AUTO_PUBLICADO')}`
    );
    // eslint-disable-next-line no-console
    console.log(
      `[Instagram][Radar][OverrideUrls] amostra pendente: ${formatShortItemList(overrideUrls.itemLogs, 'PENDENTE')}`
    );
    // eslint-disable-next-line no-console
    console.log(
      `[Instagram][Radar][OverrideUrls] amostra pulado_duplicado: ${formatShortItemList(overrideUrls.itemLogs, 'PULADO_DUPLICADO')}`
    );
  }

  if (urlQueue.processed.length > 0 || urlQueue.remainingQueued > 0) {
    const ok = urlQueue.processed.filter((p) => p.status === 'done').length;
    const fail = urlQueue.processed.filter((p) => p.status === 'failed').length;
    // eslint-disable-next-line no-console
    console.log(
      `[Instagram][Radar][UrlQueue] processadas=${urlQueue.processed.length} ok=${ok} falha=${fail}` +
        ` restante=${urlQueue.remainingQueued}`
    );
  }
}