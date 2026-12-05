/** Capitais + polos de interior com coleta diária (cron tier 1). */
export const TIER_1_DAILY: readonly string[] = [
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
  'salvador-ba',
  'sao-luis-ma',
  'sao-paulo-sp',
  'teresina-pi',
  'vitoria-es',
  'feira-de-santana-ba',
];

/** Cidades médias / turísticas — coleta semanal (cron tier 2). */
export const TIER_2_WEEKLY: readonly string[] = [
  'campinas-sp',
  'santos-sp',
  'ribeirao-preto-sp',
  'joinville-sc',
  'londrina-pr',
  'niteroi-rj',
  'campos-do-jordao-sp',
  'gramado-rs',
  'buzios-rj',
  'paraty-rj',
  'ubatuba-sp',
  'jericoacoara-ce',
  'porto-de-galinhas-pe',
  'ilheus-ba',
  'petropolis-rj',
  'caldas-novas-go',
  'foz-do-iguacu-pr',
];

export type SymplaCityTier = '1' | '2';

export function resolveCitySlugsForTier(env: NodeJS.ProcessEnv = process.env): string[] | null {
  const tier = env.TIER?.trim();
  if (tier === '1') return [...TIER_1_DAILY];
  if (tier === '2') return [...TIER_2_WEEKLY];
  return null;
}