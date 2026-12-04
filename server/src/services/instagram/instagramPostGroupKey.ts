/** Agrupa slides Apify do mesmo carrossel/post. */
export function parentPostKey(mediaId: string): string {
  const m = mediaId.match(/^(\d+)__slide_/);
  return m ? `post:${m[1]}` : `solo:${mediaId}`;
}