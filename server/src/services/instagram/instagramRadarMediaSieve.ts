import { parseInstagramPostUrl } from './parseInstagramPostUrl';

/** Chave estável para deduplicar reel/post pelo shortcode, permalink ou mediaId. */
export function instagramMediaDedupeKey(parts: {
  mediaId: string;
  permalink?: string;
}): string {
  const mediaId = parts.mediaId.trim();
  if (
    mediaId.includes('__slide_') ||
    mediaId.includes('__img_') ||
    mediaId.includes('__row_')
  ) {
    return `id:${mediaId}`;
  }

  const permalink = parts.permalink?.trim();
  if (permalink) {
    const parsed = parseInstagramPostUrl(permalink);
    if (parsed?.shortcode) return `sc:${parsed.shortcode.toLowerCase()}`;
    return `url:${permalink.split('?')[0]!.toLowerCase()}`;
  }
  const reelMatch = parts.mediaId.match(/^reel_([A-Za-z0-9_-]+)$/i);
  if (reelMatch?.[1]) return `sc:${reelMatch[1].toLowerCase()}`;
  return `id:${parts.mediaId}`;
}

export function dedupeRadarMediaBatch<T extends { mediaId: string; permalink?: string }>(
  items: T[]
): { items: T[]; skippedInBatch: number } {
  const seen = new Set<string>();
  const kept: T[] = [];
  let skippedInBatch = 0;
  for (const item of items) {
    const key = instagramMediaDedupeKey(item);
    if (seen.has(key)) {
      skippedInBatch += 1;
      continue;
    }
    seen.add(key);
    kept.push(item);
  }
  return { items: kept, skippedInBatch };
}

export function filterRadarMediaByReservedKeys<T extends { mediaId: string; permalink?: string }>(
  items: T[],
  reservedKeys: Set<string> | undefined
): { items: T[]; skippedCrossType: number } {
  if (!reservedKeys || reservedKeys.size === 0) {
    return { items, skippedCrossType: 0 };
  }
  const kept: T[] = [];
  let skippedCrossType = 0;
  for (const item of items) {
    const key = instagramMediaDedupeKey(item);
    if (reservedKeys.has(key)) {
      skippedCrossType += 1;
      continue;
    }
    kept.push(item);
  }
  return { items: kept, skippedCrossType };
}

export function registerRadarMediaKeys<T extends { mediaId: string; permalink?: string }>(
  items: T[],
  registry: Set<string>
): void {
  for (const item of items) {
    registry.add(instagramMediaDedupeKey(item));
  }
}