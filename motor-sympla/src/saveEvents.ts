import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { NormalizedSymplaEvent } from './types.js';

export function dedupeSymplaEventsByExternalId(events: NormalizedSymplaEvent[]): NormalizedSymplaEvent[] {
  const byId = new Map<string, NormalizedSymplaEvent>();
  for (const ev of events) {
    byId.set(ev.external_id, ev);
  }
  return [...byId.values()];
}

export function defaultOutputPath(citySlug: string, outputDir = 'output'): string {
  const safeSlug = citySlug.trim().replace(/[^a-zA-Z0-9-_]/g, '-');
  return path.join(outputDir, `eventos-${safeSlug}.json`);
}

/** Persistência em arquivo — plugável: troque ou chame Mongo depois do crawl. */
export async function saveEvents(
  events: NormalizedSymplaEvent[],
  options?: { citySlug?: string; outputDir?: string; outputFile?: string }
): Promise<{ path: string; count: number; events: NormalizedSymplaEvent[] }> {
  const deduped = dedupeSymplaEventsByExternalId(events);
  const citySlug = options?.citySlug ?? deduped[0]?.city_slug ?? 'cidade';
  const outputDir = options?.outputDir ?? 'output';
  const filePath = options?.outputFile ?? defaultOutputPath(citySlug, outputDir);

  await mkdir(path.dirname(filePath), { recursive: true });
  const payload = {
    source: 'sympla' as const,
    city_slug: citySlug,
    scraped_at: new Date().toISOString(),
    count: deduped.length,
    events: deduped,
  };
  await writeFile(filePath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  return { path: filePath, count: deduped.length, events: deduped };
}