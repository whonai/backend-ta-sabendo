export type FlyerExtractionMode = 'single_event' | 'multi_agenda' | 'ambiguous';

export type FlyerModeDecision = {
  mode: FlyerExtractionMode;
  reason: string;
  uniqueTimeSlots: number;
  agendaStyleRows: number;
};

function normalizeText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

/** Linhas/blocos que parecem item de programação (hora + atividade). */
export function countAgendaStyleRows(ocrText: string): number {
  const t = ocrText.trim();
  let rows = 0;

  for (const line of t.split(/\r?\n/)) {
    const l = line.trim();
    if (!l) continue;
    if (/^\d{1,2}h(?:\d{2})?\b/i.test(l)) rows += 1;
    else if (/^\d{1,2}:\d{2}\b/.test(l)) rows += 1;
    else if (/^\d{1,2}h(?:\d{2})?\s*[-–—|]/i.test(l)) rows += 1;
  }

  const pipeChunks = t.split('|').map((s) => s.trim()).filter(Boolean);
  const pipeWithTime = pipeChunks.filter((chunk) => /\b\d{1,2}h(?:\d{2})?\b/i.test(chunk)).length;
  if (pipeWithTime >= 2) {
    rows = Math.max(rows, pipeWithTime);
  }

  return rows;
}

export function countUniqueTimeSlots(ocrText: string): number {
  const timeMarkers = ocrText.match(/\b\d{1,2}h(?:\d{2})?\b/gi) ?? [];
  const clockMarkers = ocrText.match(/\b\d{1,2}:\d{2}\b/g) ?? [];
  return new Set([...timeMarkers, ...clockMarkers].map((x) => x.toLowerCase())).size;
}

function looksLikeSingleVenueShowPoster(n: string, uniqueTimes: number): boolean {
  if (uniqueTimes <= 1) return true;

  if (uniqueTimes === 2) {
    const openingPlusShow =
      /(abertura|portao|portoes|abre)/.test(n) &&
      /(show|live|apresentacao|palco|inicio do show)/.test(n);
    if (openingPlusShow) return true;

    const oneArtistOneNight =
      /(com|feat\.?|apresenta)\s+[a-z]/i.test(n) &&
      !/(programacao|programa completo|rota|cronograma)/.test(n);
    if (oneArtistOneNight && countAgendaStyleRows(n) < 2) return true;
  }

  return false;
}

const MULTI_AGENDA_HINTS = [
  'programacao',
  'cronograma',
  'rota',
  'prociss',
  'festejos',
  'alvorada',
  'jornada',
  'mostra',
  'semana',
  'dia de',
];

/**
 * Decide se o OCR é um flyer de UM evento ou programação com VÁRIOS.
 * Casos ambíguos (2 horários) podem ir ao Gemini classificador antes do split.
 */
export function decideFlyerExtractionMode(ocrText: string): FlyerModeDecision {
  const t = ocrText.trim();
  const uniqueTimeSlots = countUniqueTimeSlots(t);
  const agendaStyleRows = countAgendaStyleRows(t);
  const n = normalizeText(t);

  if (t.length < 80) {
    return {
      mode: 'single_event',
      reason: 'text_too_short_for_agenda',
      uniqueTimeSlots,
      agendaStyleRows,
    };
  }

  if (uniqueTimeSlots <= 1) {
    return {
      mode: 'single_event',
      reason: 'single_time_slot',
      uniqueTimeSlots,
      agendaStyleRows,
    };
  }

  if (looksLikeSingleVenueShowPoster(n, uniqueTimeSlots) && agendaStyleRows < 3) {
    return {
      mode: 'single_event',
      reason: 'single_show_poster',
      uniqueTimeSlots,
      agendaStyleRows,
    };
  }

  if (uniqueTimeSlots >= 3 || agendaStyleRows >= 3) {
    return {
      mode: 'multi_agenda',
      reason: 'many_slots_or_rows',
      uniqueTimeSlots,
      agendaStyleRows,
    };
  }

  const hasMultiHints = MULTI_AGENDA_HINTS.some((h) => n.includes(h));
  if (uniqueTimeSlots >= 2 && agendaStyleRows >= 2 && (hasMultiHints || t.length > 450)) {
    return {
      mode: 'multi_agenda',
      reason: 'agenda_keywords_or_long_schedule',
      uniqueTimeSlots,
      agendaStyleRows,
    };
  }

  if (uniqueTimeSlots === 2 && agendaStyleRows >= 2) {
    return {
      mode: 'ambiguous',
      reason: 'two_slots_two_rows',
      uniqueTimeSlots,
      agendaStyleRows,
    };
  }

  return {
    mode: 'single_event',
    reason: 'default_single',
    uniqueTimeSlots,
    agendaStyleRows,
  };
}

/** @deprecated Use decideFlyerExtractionMode */
export function looksLikeMultiEventAgenda(ocrText: string): boolean {
  return decideFlyerExtractionMode(ocrText).mode === 'multi_agenda';
}