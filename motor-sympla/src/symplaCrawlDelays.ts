/** Pausas entre requisições (jitter). Valores conservadores para IP de datacenter / CI. */
export const SYMPLA_EVENT_PAGE_DELAY_MS = { min: 8000, max: 16_000 } as const;
export const SYMPLA_CITY_SWITCH_DELAY_MS = { min: 45_000, max: 90_000 } as const;
export const SYMPLA_LISTING_PAGE_DELAY_MS = { min: 5000, max: 10_000 } as const;

export const SYMPLA_LISTING_SCROLL_PAUSE_MS = { min: 2500, max: 5500 } as const;

export function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function randomDelayMs(range: { min: number; max: number }): number {
  return range.min + Math.floor(Math.random() * (range.max - range.min + 1));
}

export async function jitterSleep(range: { min: number; max: number }): Promise<void> {
  await sleepMs(randomDelayMs(range));
}