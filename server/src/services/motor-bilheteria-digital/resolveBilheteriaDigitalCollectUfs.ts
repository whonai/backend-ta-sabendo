import {
  BILHETERIA_DIGITAL_ALL_BRAZIL_UFS,
  BILHETERIA_DIGITAL_COLLECT_UFS,
  type BilheteriaDigitalUf,
} from './bilheteriaDigitalConstants';

const UF_SET = new Set<string>(BILHETERIA_DIGITAL_ALL_BRAZIL_UFS);

/**
 * UFs da execução: `BILHETERIA_DIGITAL_UFS=BA,SP` ou padrão piloto `BILHETERIA_DIGITAL_COLLECT_UFS`.
 * Para nacional: use env com todas as UFs ou troque o retorno padrão para `BILHETERIA_DIGITAL_ALL_BRAZIL_UFS`.
 */
export function resolveBilheteriaDigitalCollectUfs(env: NodeJS.ProcessEnv = process.env): BilheteriaDigitalUf[] {
  const fromEnv = env.BILHETERIA_DIGITAL_UFS?.trim();
  if (fromEnv) {
    const parsed = fromEnv
      .split(/[,;\s]+/)
      .map((uf) => uf.trim().toUpperCase())
      .filter((uf) => UF_SET.has(uf));
    if (parsed.length > 0) {
      return parsed as BilheteriaDigitalUf[];
    }
  }
  return [...BILHETERIA_DIGITAL_COLLECT_UFS];
}