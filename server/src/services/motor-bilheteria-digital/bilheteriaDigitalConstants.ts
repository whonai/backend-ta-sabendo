export const BILHETERIA_DIGITAL_SOURCE = 'bilheteria_digital' as const;

export const BILHETERIA_DIGITAL_SITE_ORIGIN = 'https://www.bilheteriadigital.com';

/** Piloto Bahia; expandir trocando por `BILHETERIA_DIGITAL_ALL_BRAZIL_UFS`. */
export const BILHETERIA_DIGITAL_COLLECT_UFS = ['BA'] as const;

/**
 * Lista completa (27 UFs) — descomente em `resolveBilheteriaDigitalCollectUfs` para expansão nacional.
 * AC, AL, AP, AM, BA, CE, DF, ES, GO, MA, MT, MS, MG, PA, PB, PR, PE, PI, RJ, RN, RS, RO, RR, SC, SP, SE, TO
 */
export const BILHETERIA_DIGITAL_ALL_BRAZIL_UFS = [
  'AC',
  'AL',
  'AP',
  'AM',
  'BA',
  'CE',
  'DF',
  'ES',
  'GO',
  'MA',
  'MT',
  'MS',
  'MG',
  'PA',
  'PB',
  'PR',
  'PE',
  'PI',
  'RJ',
  'RN',
  'RS',
  'RO',
  'RR',
  'SC',
  'SP',
  'SE',
  'TO',
] as const;

export type BilheteriaDigitalUf =
  | (typeof BILHETERIA_DIGITAL_COLLECT_UFS)[number]
  | (typeof BILHETERIA_DIGITAL_ALL_BRAZIL_UFS)[number];

export function bilheteriaDigitalStateListingUrl(uf: string): string {
  const code = uf.trim().toUpperCase();
  return `${BILHETERIA_DIGITAL_SITE_ORIGIN}/${encodeURIComponent(code)}`;
}