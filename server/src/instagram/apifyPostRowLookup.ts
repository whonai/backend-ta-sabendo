import type { InstagramPostItem } from './types';

function readMediaId(raw: Record<string, unknown>): string {
  return String(raw.mediaId ?? raw.id ?? raw.pk ?? raw.shortCode ?? raw.code ?? '').trim();
}

/** Acha o post “pai” no dataset Apify (carrossel = mesma row). */
export function findApifyRowForPostItem(
  item: InstagramPostItem,
  rawRows: Record<string, unknown>[]
): Record<string, unknown> | null {
  const parentKey = item.apifyParentPostId?.trim();
  if (parentKey) {
    const byParent = rawRows.find((row) => readMediaId(row) === parentKey);
    if (byParent) return byParent;
  }

  const mediaId = item.mediaId;
  const direct = rawRows.find((row) => readMediaId(row) === mediaId);
  if (direct) return direct;

  if (mediaId.includes('__')) {
    const prefix = mediaId.split('__')[0];
    return rawRows.find((row) => readMediaId(row) === prefix) ?? null;
  }

  return null;
}