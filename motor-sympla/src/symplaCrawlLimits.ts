/** Teto explícito do Crawlee por execução de `crawler.run()` (evita truncar fila de páginas individuais). */
export const SYMPLA_MAX_REQUESTS_PER_CRAWL = 1000;

/** Orçamento mínimo de requests HTTP por cidade (listagem + vitrine + páginas de evento). */
export const SYMPLA_MAX_REQUESTS_PER_CITY = 60;

/** Garante pelo menos `maxEventPages + 15` sem ultrapassar o teto global do crawl. */
export function resolveSymplaMaxRequestsPerCity(maxEventPages: number): number {
  const floor = Math.max(SYMPLA_MAX_REQUESTS_PER_CITY, maxEventPages + 15);
  return Math.min(SYMPLA_MAX_REQUESTS_PER_CRAWL, floor);
}

export function resolveSymplaMaxRequestsPerCrawl(_maxEventPages?: number): number {
  return SYMPLA_MAX_REQUESTS_PER_CRAWL;
}