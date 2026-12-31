import type { InstagramStoryItem } from '../../instagram/types';

export type StoryVenueEntry = {
  item: InstagramStoryItem;
  venueId: string;
};

/**
 * Carrossel de divulgador: 1 slide = 1 lote (eventos distintos por imagem).
 * Demais casos: agrupa slides do mesmo post para 1 transcrição Gemini.
 */
export function batchApifyPostSlidesForVision(
  entries: StoryVenueEntry[],
  options?: { oneSlidePerBatch?: boolean }
): StoryVenueEntry[][] {
  if (options?.oneSlidePerBatch) {
    return entries.map((entry) => [entry]);
  }
  return groupApifyPostSlidesForVision(entries);
}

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
    g.sort((a, b) =>
      a.item.mediaId.localeCompare(b.item.mediaId, undefined, { numeric: true })
    );
  }
  groups.sort((a, b) =>
    a[0].item.mediaId.localeCompare(b[0].item.mediaId, undefined, { numeric: true })
  );
  return groups;

}