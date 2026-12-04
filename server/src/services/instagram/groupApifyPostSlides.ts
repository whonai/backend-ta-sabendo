import type { InstagramStoryItem } from '../../instagram/types';

export type StoryVenueEntry = {
  item: InstagramStoryItem;
  venueId: string;
};

/** Agrupa slides do mesmo post Apify (carrossel) para 1 chamada Gemini. */
export function groupApifyPostSlidesForVision(
  entries: StoryVenueEntry[]
): StoryVenueEntry[][] {
  const map = new Map<string, StoryVenueEntry[]>();

  for (const entry of entries) {
    const parent = entry.item.apifyParentPostId?.trim();
    const key = parent && parent.length > 0 ? `post:${parent}` : `solo:${entry.item.mediaId}`;
    const list = map.get(key) ?? [];
    list.push(entry);
    map.set(key, list);
  }

  const groups = [...map.values()];
  for (const g of groups) {
    g.sort((a, b) => a.item.mediaId.localeCompare(b.item.mediaId));
  }
  groups.sort((a, b) => a[0].item.mediaId.localeCompare(b[0].item.mediaId));
  return groups;
}