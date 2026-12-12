import type { GeminiFlyerExtractedFields } from './flyerIaExtractedFields';

/** Resumo objetivo pós-extração Gemini (stdout / observabilidade). */
export function logFlyerGeminiExtractionSummary(
  logPrefix: string,
  meta: {
    eventCount: number;
    frameCount: number;
    referenceYmd: string;
    hadCaption: boolean;
    genericDiscarded?: number;
    parseRetried?: boolean;
  },
  events: GeminiFlyerExtractedFields[]
): void {
  const inferredDates = events.filter((e) => e.dateInferred).length;
  const missingDates = events.filter((e) => !e.date?.trim()).length;
  const lowConf = events.filter((e) => e.confidence === 'low').length;
  const parts = [
    `ref=${meta.referenceYmd}`,
    `frames=${meta.frameCount}`,
    `eventos=${meta.eventCount}`,
    meta.hadCaption ? 'legenda=sim' : 'legenda=não',
    inferredDates ? `data_inferida=${inferredDates}` : null,
    missingDates ? `sem_data=${missingDates}` : null,
    lowConf ? `conf_baixa=${lowConf}` : null,
    meta.genericDiscarded ? `aviso_generico=${meta.genericDiscarded}` : null,
    meta.parseRetried ? 'json_retry=sim' : null,
  ].filter(Boolean);

  // eslint-disable-next-line no-console
  console.log(`${logPrefix} GEMINI_EXTRAÇÃO: ${parts.join(' · ')}`);

  for (let i = 0; i < events.length; i += 1) {
    const e = events[i]!;
    const when = [e.date, e.startTime].filter(Boolean).join(' ') || 'data?';
    const loc = [e.venueName, e.city].filter((x) => x && x !== 'Local a confirmar').join(', ');
    const flags = [
      e.dateInferred ? 'data_inf' : null,
      e.titleInferred ? 'titulo_inf' : null,
      e.confidence ? `conf=${e.confidence}` : null,
    ]
      .filter(Boolean)
      .join(',');
    // eslint-disable-next-line no-console
    console.log(
      `${logPrefix}   [${i + 1}] "${e.title.slice(0, 80)}" · ${when} · ${loc || 'local?'}${flags ? ` (${flags})` : ''}`
    );
  }
}