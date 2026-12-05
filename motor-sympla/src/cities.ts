/** Máx. páginas de evento por cidade em cada tier (quando SYMPPLA_MAX_EVENTS não está definido). */
export const SYMPLA_MAX_EVENT_PAGES_TIER_1 = 6;
export const SYMPLA_MAX_EVENT_PAGES_TIER_2 = 6;

/** Cidades por execução quando `BATCH`/`SYMPLA_BATCH` está definido. */
export const SYMPLA_TIER_CITIES_PER_BATCH = 15;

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

/** ~60 cidades — cron semanal quarta (TIER=2). */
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

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  const n = Number.parseInt((raw || '').trim(), 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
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

export function resolveCitySlugsForTier(env: NodeJS.ProcessEnv = process.env): string[] | null {
  const tier = env.TIER?.trim();
  if (tier === '1') return sliceCitySlugsForBatch(TIER_1_DAILY, env);
  if (tier === '2') return sliceCitySlugsForBatch(TIER_2_WEEKLY, env);
  return null;
}

export function resolveMaxEventPagesForTier(env: NodeJS.ProcessEnv = process.env): number | null {
  const tier = env.TIER?.trim();
  if (tier === '1') return SYMPLA_MAX_EVENT_PAGES_TIER_1;
  if (tier === '2') return SYMPLA_MAX_EVENT_PAGES_TIER_2;
  return null;
}