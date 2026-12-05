export const SYMPLA_EVENT_PAGE_DELAY_MS = { min: 4000, max: 8000 } as const;
export const SYMPLA_CITY_SWITCH_DELAY_MS = { min: 25_000, max: 40_000 } as const;
export const SYMPLA_LISTING_PAGE_DELAY_MS = { min: 2000, max: 4000 } as const;

export function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function randomDelayMs(range: { min: number; max: number }): number {
  return range.min + Math.floor(Math.random() * (range.max - range.min + 1));
}

export async function jitterSleep(range: { min: number; max: number }): Promise<void> {
  await sleepMs(randomDelayMs(range));
}