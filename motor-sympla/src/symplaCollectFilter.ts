import type { NormalizedSymplaEvent } from './types.js';
import { normalizeSymplaMatchText } from './symplaTextNormalize.js';

const TZ_BAHIA = 'America/Bahia';

/** Títulos/categorias que não são festa/agito (corporativo, saúde, curso…). */
const NON_PARTY_RE =
  /treinamento|workshop|palestra|\bcurso\b|jornada|congresso|simp[oó]sio|capacita|semin[aá]rio|mentoria|certifica|\baba\b|\btea\b|planejamento estrat[eé]gico|camerata|concerto sinf|confer[eê]ncia acad/i;

/** Festas, shows, baladas e celebrações típicas. */
const PARTY_RE =
  /festa|festival|fest\b|feste|show|baile|balada|r[eé]veillon|reveillon|carnaval|micareta|pagode|sertanejo|forr[oó]|\bfunk\b|\bdj\b|\blive\b|open bar|party|sunset|afterparty|boate|club|agito|vibe|ano\s*novo|natal\b|pr[eé]\s*cot|pr[eé]-cot/i;

export type SymplaCollectDateWindow = {
  fromYmd: string;
  toYmd: string;
};

export type SymplaCollectFilterResult =
  | { accept: true; reason: 'date_and_party' }
  | { accept: false; reason: 'out_of_date_window' | 'not_party' | 'non_party_type' };

function ymdInBahia(date: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ_BAHIA, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

function parseYmdBounds(ymd: string): { start: Date; end: Date } {
  return {
    start: new Date(`${ymd}T00:00:00-03:00`),
    end: new Date(`${ymd}T23:59:59.999-03:00`),
  };
}

/** Lê env com nome canônico `SYMPLA_*`; aceita typo legado `SYMPPLA_*` quando existir. */
function symplaEnvValue(env: NodeJS.ProcessEnv, canonical: string, legacyTypo: string): string | undefined {
  const primary = env[canonical]?.trim();
  if (primary) return primary;
  return env[legacyTypo]?.trim();
}

function symplaEnvTruthy(env: NodeJS.ProcessEnv, canonical: string, legacyTypo: string): boolean {
  const raw = symplaEnvValue(env, canonical, legacyTypo);
  return raw === '1' || raw === 'true';
}

export function resolveSymplaCollectDateWindow(env: NodeJS.ProcessEnv = process.env): SymplaCollectDateWindow {
  const fromEnv = symplaEnvValue(env, 'SYMPLA_FILTER_FROM', 'SYMPPLA_FILTER_FROM');
  const toEnv = symplaEnvValue(env, 'SYMPLA_FILTER_TO', 'SYMPPLA_FILTER_TO');

  const today = new Date();
  const fromYmd = fromEnv && /^\d{4}-\d{2}-\d{2}$/.test(fromEnv) ? fromEnv : ymdInBahia(today);

  if (toEnv && /^\d{4}-\d{2}-\d{2}$/.test(toEnv)) {
    return { fromYmd, toYmd: toEnv };
  }

  const year = fromYmd.slice(0, 4);
  return { fromYmd, toYmd: `${year}-12-31` };
}

export function eventOverlapsDateWindow(
  startIso: string,
  endIso: string | null,
  window: SymplaCollectDateWindow
): boolean {
  const eventStart = new Date(startIso);
  const eventEnd = endIso ? new Date(endIso) : eventStart;
  if (Number.isNaN(eventStart.getTime())) return false;

  const { start: winStart } = parseYmdBounds(window.fromYmd);
  const { end: winEnd } = parseYmdBounds(window.toYmd);

  return eventEnd >= winStart && eventStart <= winEnd;
}

/** Janela padrão na listagem (local/sem env): hoje → hoje+N dias (America/Bahia). CI usa `SYMPLA_LISTING_WINDOW_DAYS=45`. */
export const SYMPLA_DEFAULT_LISTING_WINDOW_DAYS = 14;

/** Teto do clamp em `resolveSymplaListingWeekDateWindow` (early stop evita scroll excessivo além disso). */
export const SYMPLA_MAX_LISTING_WINDOW_DAYS = 45;

function addDaysToYmd(ymd: string, days: number): string {
  const { start } = parseYmdBounds(ymd);
  const next = new Date(start.getTime() + days * 24 * 60 * 60 * 1000);
  return ymdInBahia(next);
}

export function resolveSymplaListingWeekDateWindow(
  now: Date = new Date(),
  env: NodeJS.ProcessEnv = process.env
): SymplaCollectDateWindow {
  const daysRaw = symplaEnvValue(env, 'SYMPLA_LISTING_WINDOW_DAYS', 'SYMPPLA_LISTING_WINDOW_DAYS');
  const days =
    daysRaw && Number.isFinite(Number(daysRaw))
      ? Math.min(SYMPLA_MAX_LISTING_WINDOW_DAYS, Math.max(1, Number(daysRaw)))
      : SYMPLA_DEFAULT_LISTING_WINDOW_DAYS;
  const fromYmd = ymdInBahia(now);
  const toYmd = addDaysToYmd(fromYmd, days);
  return { fromYmd, toYmd };
}

/** Só eventos com início entre o começo de hoje e o fim do dia (hoje+N). */
export function eventStartWithinListingWeekWindow(
  startIso: string,
  window: SymplaCollectDateWindow
): boolean {
  const eventStart = new Date(startIso);
  if (Number.isNaN(eventStart.getTime())) return false;
  const { start: winStart } = parseYmdBounds(window.fromYmd);
  const { end: winEnd } = parseYmdBounds(window.toYmd);
  return eventStart >= winStart && eventStart <= winEnd;
}

/**
 * Curadoria da vitrine: aceita início na janela ou evento já em andamento que ainda
 * intercepta a janela (ex.: começou antes de hoje e termina hoje ou depois).
 */
export function eventWithinListingWeekWindow(
  startIso: string,
  endIso: string | null | undefined,
  window: SymplaCollectDateWindow
): boolean {
  const start = startIso?.trim();
  if (!start) return false;
  if (eventStartWithinListingWeekWindow(start, window)) return true;
  return eventOverlapsDateWindow(start, endIso ?? null, window);
}

export function eventStartAfterListingWeekWindow(
  startIso: string,
  window: SymplaCollectDateWindow
): boolean {
  const eventStart = new Date(startIso);
  if (Number.isNaN(eventStart.getTime())) return false;
  const { end: winEnd } = parseYmdBounds(window.toYmd);
  return eventStart > winEnd;
}

function normalizeForMatch(text: string): string {
  return normalizeSymplaMatchText(text);
}

/** Só festas/agito — exclui cursos, palestras, jornadas etc. */
export function classifySymplaPartyTitle(title: string): SymplaCollectFilterResult {
  const t = normalizeForMatch(title);
  if (NON_PARTY_RE.test(t)) {
    return { accept: false, reason: 'non_party_type' };
  }
  if (PARTY_RE.test(t)) {
    return { accept: true, reason: 'date_and_party' };
  }
  return { accept: false, reason: 'not_party' };
}

export type SymplaCollectFilterMode = {
  filterByDate: boolean;
  filterPartyOnly: boolean;
  window: SymplaCollectDateWindow;
};

export function resolveSymplaCollectFilterMode(env: NodeJS.ProcessEnv = process.env): SymplaCollectFilterMode {
  return {
    filterByDate: symplaEnvTruthy(env, 'SYMPLA_FILTER_DATE', 'SYMPPLA_FILTER_DATE'),
    filterPartyOnly: symplaEnvTruthy(env, 'SYMPLA_FILTER_PARTY', 'SYMPPLA_FILTER_PARTY'),
    window: resolveSymplaCollectDateWindow(env),
  };
}

export function filterSymplaEvent(
  event: NormalizedSymplaEvent,
  mode: SymplaCollectFilterMode
): SymplaCollectFilterResult {
  if (!mode.filterByDate && !mode.filterPartyOnly) {
    return { accept: true, reason: 'date_and_party' };
  }
  if (mode.filterByDate && !eventOverlapsDateWindow(event.start_date, event.end_date, mode.window)) {
    return { accept: false, reason: 'out_of_date_window' };
  }
  if (mode.filterPartyOnly) {
    return classifySymplaPartyTitle(event.title);
  }
  return { accept: true, reason: 'date_and_party' };
}

export function filterSymplaEventsForCollect(
  events: NormalizedSymplaEvent[],
  mode: SymplaCollectFilterMode
): { kept: NormalizedSymplaEvent[]; skipped: number } {
  const kept: NormalizedSymplaEvent[] = [];
  let skipped = 0;
  for (const ev of events) {
    const verdict = filterSymplaEvent(ev, mode);
    if (verdict.accept) kept.push(ev);
    else skipped += 1;
  }
  return { kept, skipped };
}