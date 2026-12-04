import type { InstagramStoryItem } from '../../instagram/types';

/** Mantém só os slides do post mais recente (carrossel = 1 grupo). */
export function filterStoriesToLatestPostOnly(items: InstagramStoryItem[]): InstagramStoryItem[] {
  if (items.length <= 1) return items;

  const groups = new Map<string, InstagramStoryItem[]>();
  for (const item of items) {
    const key = item.apifyParentPostId?.trim() || `solo:${item.mediaId}`;
    const list = groups.get(key) ?? [];
    list.push(item);
    groups.set(key, list);
  }

  let bestKey = '';
  let bestTs = -Infinity;
  for (const [key, group] of groups) {
    const ts = Math.max(
      ...group.map((i) => {
        const parsed = Date.parse(i.timestamp || '');
        return Number.isFinite(parsed) ? parsed : 0;
      })
    );
    if (ts >= bestTs) {
      bestTs = ts;
      bestKey = key;
    }
  }

  const picked = groups.get(bestKey);
  return picked && picked.length > 0 ? picked : items;
}