/** Máx. páginas de evento por cidade em cada tier (quando SYMPPLA_MAX_EVENTS não está definido). */
export const SYMPLA_MAX_EVENT_PAGES_TIER_1 = 30;
export const SYMPLA_MAX_EVENT_PAGES_TIER_2 = 6;

/** Cidades por execução em fatiamento legado (chunks sequenciais) do tier 1. */
export const SYMPLA_TIER_CITIES_PER_BATCH = 15;

/** Fatias round-robin do tier 2 (seg–sáb, cada fatia 2×/semana). */
export const SYMPLA_TIER_2_ROTATION_BATCHES = 3;

/** Fatias round-robin do tier 1 (~75 cidades; padrão 6 fatias ≈ 13 cidades/execução diária). */
export const SYMPLA_TIER_1_ROTATION_BATCHES = 6;

export const DEFAULT_SYMPLA_SCHEDULE_TZ = 'America/Sao_Paulo';

/** Sempre no início de cada execução TIER=1 (fora do round-robin). */
export const TIER_1_PINNED_CITY_SLUGS: readonly string[] = [
  'salvador-ba',
  'feira-de-santana-ba',
];

/** ~75 cidades — cron diário (TIER=1). Slugs Sympla: cidade-uf, minúsculo, sem acento. */
export const TIER_1_DAILY: readonly string[] = [
  'salvador-ba',
  'feira-de-santana-ba',
  'aracaju-se',
  'belem-pa',
  'belo-horizonte-mg',
  'boa-vista-rr',
  'brasilia-df',
  'campo-grande-ms',
  'cuiaba-mt',
  'curitiba-pr',
  'florianopolis-sc',
  'fortaleza-ce',
  'goiania-go',
  'joao-pessoa-pb',
  'macapa-ap',
  'maceio-al',
  'manaus-am',
  'natal-rn',
  'palmas-to',
  'porto-alegre-rs',
  'porto-velho-ro',
  'recife-pe',
  'rio-branco-ac',
  'rio-de-janeiro-rj',
  'sao-luis-ma',
  'sao-paulo-sp',
  'teresina-pi',
  'vitoria-es',
  'campinas-sp',
  'guarulhos-sp',
  'sao-bernardo-do-campo-sp',
  'santo-andre-sp',
  'osasco-sp',
  'sao-jose-dos-campos-sp',
  'ribeirao-preto-sp',
  'sorocaba-sp',
  'santos-sp',
  'jundiai-sp',
  'piracicaba-sp',
  'bauru-sp',
  'sao-jose-do-rio-preto-sp',
  'niteroi-rj',
  'nova-iguacu-rj',
  'duque-de-caxias-rj',
  'uberlandia-mg',
  'contagem-mg',
  'juiz-de-fora-mg',
  'betim-mg',
  'montes-claros-mg',
  'londrina-pr',
  'maringa-pr',
  'foz-do-iguacu-pr',
  'cascavel-pr',
  'joinville-sc',
  'blumenau-sc',
  'balneario-camboriu-sc',
  'itajai-sc',
  'chapeco-sc',
  'caxias-do-sul-rs',
  'pelotas-rs',
  'canoas-rs',
  'santa-maria-rs',
  'vila-velha-es',
  'serra-es',
  'aparecida-de-goiania-go',
  'anapolis-go',
  'jaboatao-dos-guararapes-pe',
  'olinda-pe',
  'caruaru-pe',
  'petrolina-pe',
  'campina-grande-pb',
  'mossoro-rn',
  'caucaia-ce',
  'juazeiro-do-norte-ce',
  'imperatriz-ma',
  'santarem-pa',
  'maraba-pa',
];

/** ~60 cidades — tier 2 em 3 fatias round-robin (2×/semana cada). */
export const TIER_2_WEEKLY: readonly string[] = [
  'vitoria-da-conquista-ba',
  'ilheus-ba',
  'porto-seguro-ba',
  'camacari-ba',
  'lauro-de-freitas-ba',
  'juazeiro-ba',
  'barreiras-ba',
  'itacare-ba',
  'petropolis-rj',
  'teresopolis-rj',
  'armacao-dos-buzios-rj',
  'cabo-frio-rj',
  'macae-rj',
  'campos-dos-goytacazes-rj',
  'volta-redonda-rj',
  'angra-dos-reis-rj',
  'paraty-rj',
  'uberaba-mg',
  'governador-valadares-mg',
  'ipatinga-mg',
  'pocos-de-caldas-mg',
  'ouro-preto-mg',
  'divinopolis-mg',
  'sete-lagoas-mg',
  'franca-sp',
  'taubate-sp',
  'marilia-sp',
  'presidente-prudente-sp',
  'araraquara-sp',
  'sao-carlos-sp',
  'americana-sp',
  'indaiatuba-sp',
  'itu-sp',
  'campos-do-jordao-sp',
  'ubatuba-sp',
  'ilhabela-sp',
  'guaruja-sp',
  'ponta-grossa-pr',
  'guarapuava-pr',
  'criciuma-sc',
  'lages-sc',
  'jaragua-do-sul-sc',
  'passo-fundo-rs',
  'novo-hamburgo-rs',
  'gramado-rs',
  'canela-rs',
  'bento-goncalves-rs',
  'rio-grande-rs',
  'dourados-ms',
  'bonito-ms',
  'rondonopolis-mt',
  'sinop-mt',
  'rio-verde-go',
  'caldas-novas-go',
  'pirenopolis-go',
  'arapiraca-al',
  'araguaina-to',
  'sobral-ce',
  'parnaiba-pi',
];

export type SymplaCityTier = '1' | '2';

const WEEKDAY_MON0: Record<string, number> = {
  Mon: 0,
  Tue: 1,
  Wed: 2,
  Thu: 3,
  Fri: 4,
  Sat: 5,
  Sun: 6,
};

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  const n = Number.parseInt((raw || '').trim(), 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

/** Índice de fatia 0-based (`BATCH` / `SYMPLA_BATCH`). */
export function parseSymplaBatchIndex(raw: string | undefined): number | null {
  if (raw == null || raw.trim() === '') return null;
  const n = Number.parseInt(raw.trim(), 10);
  if (!Number.isFinite(n) || n < 0) return null;
  return n;
}

function tierFromEnv(env: NodeJS.ProcessEnv): string | undefined {
  return env.TIER?.trim();
}

export function resolveTier1TotalBatches(env: NodeJS.ProcessEnv = process.env): number {
  const explicit = parsePositiveInt(env.TOTAL_BATCHES ?? env.SYMPLA_TOTAL_BATCHES, 0);
  if (explicit > 0) return explicit;
  return SYMPLA_TIER_1_ROTATION_BATCHES;
}

export function resolveTotalBatches(env: NodeJS.ProcessEnv = process.env): number {
  const explicit = parsePositiveInt(env.TOTAL_BATCHES ?? env.SYMPLA_TOTAL_BATCHES, 0);
  if (explicit > 0) return explicit;
  if (tierFromEnv(env) === '1') return SYMPLA_TIER_1_ROTATION_BATCHES;
  return SYMPLA_TIER_2_ROTATION_BATCHES;
}

/** Segunda=0 … domingo=6 no fuso informado. */
export function weekdayIndexMon0InTimeZone(
  date: Date,
  timeZone: string = DEFAULT_SYMPLA_SCHEDULE_TZ
): number {
  const weekday = new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short' }).format(date);
  return WEEKDAY_MON0[weekday] ?? 0;
}

/**
 * Fatia automática do tier 2: seg→0, ter→1, qua→2, qui→0, sex→1, sáb→2; domingo → null.
 */
export function resolveTier2BatchIndexFromSchedule(
  now: Date = new Date(),
  env: NodeJS.ProcessEnv = process.env
): number | null {
  const tz = env.SYMPLA_SCHEDULE_TZ?.trim() || DEFAULT_SYMPLA_SCHEDULE_TZ;
  const mon0 = weekdayIndexMon0InTimeZone(now, tz);
  if (mon0 === 6) return null;
  const total = resolveTotalBatches(env);
  return mon0 % total;
}

export function resolveTier2BatchIndex(
  env: NodeJS.ProcessEnv = process.env,
  now: Date = new Date()
): number | null {
  const fromEnv = parseSymplaBatchIndex(env.BATCH ?? env.SYMPLA_BATCH);
  const total = resolveTotalBatches(env);
  if (fromEnv != null) return fromEnv % total;
  return resolveTier2BatchIndexFromSchedule(now, env);
}

function zonedCalendarDateParts(
  date: Date,
  timeZone: string
): { year: number; month: number; day: number } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
  }).formatToParts(date);
  const read = (type: Intl.DateTimeFormatPartTypes): number => {
    const v = parts.find((p) => p.type === type)?.value;
    return Number.parseInt(v ?? '0', 10);
  };
  return { year: read('year'), month: read('month'), day: read('day') };
}

/** Número da semana ISO (1–53) no fuso informado. */
export function isoWeekNumberInTimeZone(
  date: Date,
  timeZone: string = DEFAULT_SYMPLA_SCHEDULE_TZ
): number {
  const { year, month, day } = zonedCalendarDateParts(date, timeZone);
  const utc = new Date(Date.UTC(year, month - 1, day));
  const dayNum = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  return Math.ceil(((utc.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
}

/** Seg/qu/sex do cron tier 1 → 0/1/2; outros dias → fallback `mon0 % 3`. */
export function resolveTier1CronSlotIndex(mon0Weekday: number): number {
  switch (mon0Weekday) {
    case 0:
      return 0;
    case 2:
      return 1;
    case 4:
      return 2;
    default:
      return mon0Weekday % 3;
  }
}

/**
 * Fatia automática tier 1 (cron seg/qua/sex): semana ISO par → lotes 0–2;
 * ímpar → lotes 3–5, pelo slot seg=0, qua=1, sex=2.
 */
export function resolveTier1BatchIndexFromSchedule(
  now: Date = new Date(),
  env: NodeJS.ProcessEnv = process.env
): number {
  const tz = env.SYMPLA_SCHEDULE_TZ?.trim() || DEFAULT_SYMPLA_SCHEDULE_TZ;
  const mon0 = weekdayIndexMon0InTimeZone(now, tz);
  const slot = resolveTier1CronSlotIndex(mon0);
  const isoWeek = isoWeekNumberInTimeZone(now, tz);
  const halfOffset = isoWeek % 2 === 0 ? 0 : 3;
  return halfOffset + slot;
}

export function resolveTier1BatchIndex(
  env: NodeJS.ProcessEnv = process.env,
  now: Date = new Date()
): number {
  const fromEnv = parseSymplaBatchIndex(env.BATCH ?? env.SYMPLA_BATCH);
  const total = resolveTier1TotalBatches(env);
  if (fromEnv != null) return fromEnv % total;
  return resolveTier1BatchIndexFromSchedule(now, env);
}

function tier1UsesFullListBatch(env: NodeJS.ProcessEnv): boolean {
  const mode = (env.SYMPLA_TIER1_BATCH_MODE ?? env.SYMPLA_TIER_1_BATCH_MODE ?? '')
    .trim()
    .toLowerCase();
  return mode === 'full' || mode === 'all' || mode === 'complete';
}

export function partitionCitySlugsRoundRobin(
  slugs: readonly string[],
  batchIndex: number,
  totalBatches: number
): string[] {
  if (totalBatches <= 1) return [...slugs];
  const normalized = ((batchIndex % totalBatches) + totalBatches) % totalBatches;
  return slugs.filter((_, index) => index % totalBatches === normalized);
}

const TIER_1_PINNED_SET = new Set<string>(TIER_1_PINNED_CITY_SLUGS);

function tier1CitySlugsForRotation(): string[] {
  return TIER_1_DAILY.filter((slug) => !TIER_1_PINNED_SET.has(slug));
}

function withTier1PinnedCitySlugs(rotationSlice: string[]): string[] {
  const tail = rotationSlice.filter((slug) => !TIER_1_PINNED_SET.has(slug));
  return [...TIER_1_PINNED_CITY_SLUGS, ...tail];
}

function resolveTier1RotatingCitySlugs(batchIndex: number, total: number): string[] {
  const slice = partitionCitySlugsRoundRobin(tier1CitySlugsForRotation(), batchIndex, total);
  return withTier1PinnedCitySlugs(slice);
}

/** `BATCH=1` → cidades 1–N; `BATCH=2` → N+1–2N (N = SYMPLA_BATCH_SIZE ou 15). */
export function sliceCitySlugsForBatch(
  slugs: readonly string[],
  env: NodeJS.ProcessEnv = process.env
): string[] {
  const batch = parsePositiveInt(env.BATCH ?? env.SYMPLA_BATCH, 0);
  if (batch <= 0) return [...slugs];

  const perBatch = parsePositiveInt(
    env.SYMPLA_BATCH_SIZE,
    SYMPLA_TIER_CITIES_PER_BATCH
  );
  const start = (batch - 1) * perBatch;
  return slugs.slice(start, start + perBatch);
}

function tier2UsesLegacyChunkBatch(env: NodeJS.ProcessEnv): boolean {
  const mode = (env.SYMPLA_BATCH_MODE ?? env.SYMPLA_TIER2_BATCH_MODE ?? '').trim().toLowerCase();
  if (mode === 'chunk' || mode === 'sequential' || mode === 'legacy') return true;
  return parsePositiveInt(env.SYMPLA_BATCH_SIZE, 0) > 0;
}

function resolveTier2CitySlugs(env: NodeJS.ProcessEnv): string[] {
  if (tier2UsesLegacyChunkBatch(env)) {
    return sliceCitySlugsForBatch(TIER_2_WEEKLY, env);
  }
  const batchIndex = resolveTier2BatchIndex(env);
  if (batchIndex == null) return [];
  const total = resolveTotalBatches(env);
  return partitionCitySlugsRoundRobin(TIER_2_WEEKLY, batchIndex, total);
}

export function describeSymplaTierBatch(env: NodeJS.ProcessEnv = process.env): string | null {
  const tier = env.TIER?.trim();
  if (tier === '2') {
    const total = resolveTotalBatches(env);
    const batchIndex = resolveTier2BatchIndex(env);
    if (batchIndex == null) return 'tier=2 fatia=— (domingo; nenhuma cidade)';
    const fromEnv = parseSymplaBatchIndex(env.BATCH ?? env.SYMPLA_BATCH);
    const source = fromEnv != null ? 'manual' : 'agenda';
    return `tier=2 fatia=${batchIndex}/${total} (${source})`;
  }
  if (tier === '1') {
    const chunk = parsePositiveInt(env.BATCH ?? env.SYMPLA_BATCH, 0);
    if (chunk > 0) return `tier=1 chunk legado BATCH=${chunk}`;
    if (tier1UsesFullListBatch(env)) return 'tier=1 completo (SYMPLA_TIER1_BATCH_MODE=full)';
    const total = resolveTier1TotalBatches(env);
    const batchIndex = resolveTier1BatchIndex(env);
    const fromEnv = parseSymplaBatchIndex(env.BATCH ?? env.SYMPLA_BATCH);
    const source = fromEnv != null ? 'manual' : 'agenda';
    return `tier=1 fatia=${batchIndex}/${total} (${source})`;
  }
  return null;
}

export function resolveCitySlugsForTier(env: NodeJS.ProcessEnv = process.env): string[] | null {
  const tier = env.TIER?.trim();
  if (tier === '1') {
    const legacyChunk = parsePositiveInt(env.BATCH ?? env.SYMPLA_BATCH, 0);
    if (legacyChunk > 0) return sliceCitySlugsForBatch(TIER_1_DAILY, env);
    if (tier1UsesFullListBatch(env)) return [...TIER_1_DAILY];
    const batchIndex = resolveTier1BatchIndex(env);
    const total = resolveTier1TotalBatches(env);
    return resolveTier1RotatingCitySlugs(batchIndex, total);
  }
  if (tier === '2') return resolveTier2CitySlugs(env);
  return null;
}

export function resolveMaxEventPagesForTier(env: NodeJS.ProcessEnv = process.env): number | null {
  const tier = env.TIER?.trim();
  if (tier === '1') return SYMPLA_MAX_EVENT_PAGES_TIER_1;
  if (tier === '2') return SYMPLA_MAX_EVENT_PAGES_TIER_2;
  return null;
}