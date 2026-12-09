import { InstagramPostItem, InstagramReelItem, InstagramStoryItem } from './types';

function readImageUrl(raw: Record<string, unknown>): string {
  return String(
    raw.displayUrl ?? raw.imageUrl ?? raw.mediaUrl ?? raw.url ?? raw.thumbnailUrl ?? ''
  ).trim();
}

function readMediaId(raw: Record<string, unknown>): string {
  return String(raw.mediaId ?? raw.id ?? raw.pk ?? raw.shortCode ?? raw.code ?? '').trim();
}

function readUsername(raw: Record<string, unknown>, fallbackUsername: string): string {
  return String(raw.username ?? raw.ownerUsername ?? raw.userName ?? fallbackUsername)
    .replace(/^@/, '')
    .toLowerCase();
}

function readTimestamp(raw: Record<string, unknown>): string {
  const ts = raw.timestamp ?? raw.takenAt ?? raw.createdAt ?? raw.taken_at;
  if (ts == null || ts === '') return new Date().toISOString();
  if (typeof ts === 'number') {
    const ms = ts > 1e12 ? ts : ts * 1000;
    return new Date(ms).toISOString();
  }
  return String(ts);
}

function mediaTypeFromRaw(raw: Record<string, unknown>): 'image' | 'video' {
  const typeRaw = String(raw.mediaType ?? raw.type ?? raw.__typename ?? '').toLowerCase();
  return typeRaw.includes('video') || Boolean(raw.videoUrl) ? 'video' : 'image';
}

function isApifySidecarRow(raw: Record<string, unknown>): boolean {
  const typeRaw = String(
    raw.type ?? raw.mediaType ?? raw.__typename ?? raw.productType ?? ''
  ).toLowerCase();
  if (typeRaw.includes('sidecar') || typeRaw.includes('carousel')) {
    return true;
  }
  if (raw.isCarousel === true || raw.isSidecar === true) {
    return true;
  }
  const childLen = Number(
    raw.carouselMediaCount ?? raw.childPostsCount ?? raw.sidecarChildCount ?? 0
  );
  return Number.isFinite(childLen) && childLen > 1;
}

function readCarouselSlideIndex(raw: Record<string, unknown>): number | undefined {
  const candidates = [raw.carouselIndex, raw.index, raw.position, raw.slideIndex];
  for (const c of candidates) {
    if (typeof c === 'number' && Number.isFinite(c)) return Math.floor(c);
    if (typeof c === 'string' && c.trim() !== '') {
      const n = Number(c);
      if (Number.isFinite(n)) return Math.floor(n);
    }
  }
  return undefined;
}

function mediaIdNeedsSlideSuffix(
  row: Record<string, unknown>,
  targets: { idSuffix: string }[]
): boolean {
  if (targets.length > 1) return true;
  if (targets[0]?.idSuffix !== 'main') return true;
  if (isApifySidecarRow(row)) return true;
  return readCarouselSlideIndex(row) != null;
}

function readVideoUrl(raw: Record<string, unknown>): string {
  const direct = String(raw.videoUrl ?? raw.video ?? '').trim();
  if (direct) return direct;
  if (mediaTypeFromRaw(raw) === 'video') {
    return readImageUrl(raw);
  }
  return '';
}

function reelPermalink(row: Record<string, unknown>): string | undefined {
  const fromField = row.permalink ? String(row.permalink) : row.url ? String(row.url) : '';
  if (fromField) return fromField;
  const shortCode = row.shortCode ?? row.code;
  if (shortCode) return `https://www.instagram.com/reel/${String(shortCode)}/`;
  return undefined;
}

export function isLikelyApifyReelRow(raw: Record<string, unknown>): boolean {
  const typeRaw = String(raw.type ?? raw.productType ?? raw.__typename ?? '').toLowerCase();
  const link = String(raw.url ?? raw.permalink ?? '').toLowerCase();
  return (
    typeRaw.includes('clip') ||
    typeRaw.includes('reel') ||
    link.includes('/reel/') ||
    link.includes('/reels/')
  );
}

/** Expande carrossel (childPosts / images) em um item de mídia por slide. */
export function expandApifyRowToImageTargets(
  raw: Record<string, unknown>
): { url: string; idSuffix: string; mediaType: 'image' | 'video' }[] {
  const childPosts =
    raw.childPosts ??
    raw.children ??
    raw.carouselMedia ??
    raw.sidecarChildren ??
    raw.edgeSidecarToChildren;
  if (Array.isArray(childPosts) && childPosts.length > 0) {
    const out: { url: string; idSuffix: string; mediaType: 'image' | 'video' }[] = [];
    childPosts.forEach((entry, index) => {
      if (!entry || typeof entry !== 'object') return;
      const child = entry as Record<string, unknown>;
      const url = readImageUrl(child);
      if (!url) return;
      const childId = readMediaId(child) || String(index);
      out.push({
        url,
        idSuffix: `slide_${index}_${childId}`,
        mediaType: mediaTypeFromRaw(child),
      });
    });
    if (out.length > 0) return out;
  }

  const images =
    raw.images ??
    raw.imageUrls ??
    raw.sidecarImages ??
    (Array.isArray(raw.displayResources) ? raw.displayResources : undefined);
  if (Array.isArray(images) && images.length > 1) {
    return images
      .map((img, index) => {
        const url =
          typeof img === 'string'
            ? img.trim()
            : img && typeof img === 'object'
              ? readImageUrl(img as Record<string, unknown>)
              : '';
        if (!url) return null;
        return { url, idSuffix: `img_${index}`, mediaType: 'image' as const };
      })
      .filter((x): x is { url: string; idSuffix: string; mediaType: 'image' } => x != null);
  }

  const mainUrl = readImageUrl(raw);
  if (!mainUrl) return [];
  const slideIndex = readCarouselSlideIndex(raw);
  const idSuffix =
    slideIndex != null ? `slide_${slideIndex}_${readMediaId(raw) || slideIndex}` : 'main';
  return [{ url: mainUrl, idSuffix, mediaType: mediaTypeFromRaw(raw) }];
}

export function mapApifyRowToStory(
  raw: Record<string, unknown>,
  fallbackUsername: string
): InstagramStoryItem | null {
  const username = readUsername(raw, fallbackUsername);
  const mediaId = readMediaId(raw);
  const mediaUrl = readImageUrl(raw);
  if (!mediaId || !mediaUrl) return null;

  return {
    mediaId,
    username,
    mediaType: mediaTypeFromRaw(raw),
    mediaUrl,
    thumbnailUrl: raw.thumbnailUrl ? String(raw.thumbnailUrl) : undefined,
    timestamp: readTimestamp(raw),
    permalink: raw.permalink ? String(raw.permalink) : raw.url ? String(raw.url) : undefined,
    caption: raw.caption ? String(raw.caption) : raw.text ? String(raw.text) : undefined,
  };
}

function countApifyParentIds(rows: Record<string, unknown>[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const parentId =
      readMediaId(row) || String(row.shortCode ?? row.code ?? '').trim() || '';
    if (!parentId) continue;
    counts.set(parentId, (counts.get(parentId) ?? 0) + 1);
  }
  return counts;
}

export function mapApifyRowsToPosts(
  rows: Record<string, unknown>[],
  fallbackUsername: string
): InstagramPostItem[] {
  const posts: InstagramPostItem[] = [];
  const parentIdCounts = countApifyParentIds(rows);
  const parentRowIndex = new Map<string, number>();

  for (const row of rows) {
    const username = readUsername(row, fallbackUsername);
    const parentId =
      readMediaId(row) || String(row.shortCode ?? row.code ?? '').trim() || readUsername(row, fallbackUsername);
    const duplicateParent =
      Boolean(parentId) && (parentIdCounts.get(parentId) ?? 0) > 1;
    const caption = row.caption ? String(row.caption) : row.text ? String(row.text) : undefined;
    const timestamp = readTimestamp(row);
    const permalink = row.permalink
      ? String(row.permalink)
      : row.url
        ? String(row.url)
        : row.shortCode
          ? `https://www.instagram.com/p/${String(row.shortCode)}/`
          : undefined;

    let targets = expandApifyRowToImageTargets(row);
    if (targets.length === 0) continue;

    if (
      duplicateParent &&
      targets.length === 1 &&
      targets[0]?.idSuffix === 'main' &&
      readCarouselSlideIndex(row) == null
    ) {
      const rowIdx = parentRowIndex.get(parentId) ?? 0;
      parentRowIndex.set(parentId, rowIdx + 1);
      targets = [
        {
          ...targets[0],
          idSuffix: `row_${rowIdx}`,
        },
      ];
    }

    const needsSlideSuffix =
      mediaIdNeedsSlideSuffix(row, targets) || duplicateParent;

    targets.forEach((target) => {
      const mediaId = needsSlideSuffix
        ? `${parentId || 'post'}__${target.idSuffix}`
        : parentId || `post__${target.idSuffix}`;
      posts.push({
        mediaId,
        username,
        sourceUsername: username,
        apifyParentPostId: parentId || undefined,
        mediaType: target.mediaType,
        mediaUrl: target.url,
        thumbnailUrl: row.thumbnailUrl ? String(row.thumbnailUrl) : undefined,
        caption,
        timestamp,
        permalink,
      });
    });
  }

  return posts;
}

export function mapApifyRowsToReels(
  rows: Record<string, unknown>[],
  fallbackUsername: string
): InstagramReelItem[] {
  const reels: InstagramReelItem[] = [];

  for (const row of rows) {
    const videoUrl = readVideoUrl(row);
    if (!videoUrl) continue;

    const username = readUsername(row, fallbackUsername);
    const shortcode = String(row.shortCode ?? row.code ?? '').trim();
    const parentId = readMediaId(row) || shortcode || readUsername(row, fallbackUsername);
    const mediaId = shortcode ? `reel_${shortcode}` : `reel_${parentId}`;

    reels.push({
      mediaId,
      username,
      sourceUsername: username,
      videoUrl,
      thumbnailUrl: row.thumbnailUrl ? String(row.thumbnailUrl) : undefined,
      caption: row.caption ? String(row.caption) : row.text ? String(row.text) : undefined,
      timestamp: readTimestamp(row),
      permalink: reelPermalink(row),
    });
  }

  return reels;
}

/** Reforço local quando Apify já filtrou por `onlyPostsNewerThan`. */
export function filterMediaItemsByLookbackDays<T extends { timestamp?: string }>(
  items: T[],
  lookbackDays: number
): T[] {
  if (!Number.isFinite(lookbackDays) || lookbackDays <= 0) return items;
  const cutoffMs = Date.now() - lookbackDays * 24 * 60 * 60 * 1000;
  return items.filter((item) => {
    const ts = item.timestamp?.trim();
    if (!ts) return false;
    const ms = Date.parse(ts);
    return Number.isFinite(ms) && ms >= cutoffMs;
  });
}

export function reelItemToStoryItem(reel: InstagramReelItem): InstagramStoryItem {
  return {
    mediaId: reel.mediaId,
    username: reel.username,
    sourceUsername: reel.sourceUsername,
    mediaType: 'video',
    mediaUrl: reel.videoUrl,
    thumbnailUrl: reel.thumbnailUrl,
    timestamp: reel.timestamp,
    permalink: reel.permalink,
    caption: reel.caption,
  };
}

export function postItemsToStoryItems(items: InstagramPostItem[]): InstagramStoryItem[] {
  return items.map((p) => ({
    mediaId: p.mediaId,
    username: p.username,
    sourceUsername: p.sourceUsername,
    apifyParentPostId: p.apifyParentPostId,
    mediaType: p.mediaType,
    mediaUrl: p.mediaUrl,
    thumbnailUrl: p.thumbnailUrl,
    timestamp: p.timestamp,
    permalink: p.permalink,
    caption: p.caption,
  }));
}

export function flattenApifyDatasetItems(dataset: unknown): Record<string, unknown>[] {
  if (!Array.isArray(dataset)) return [];
  const flat: Record<string, unknown>[] = [];
  for (const row of dataset) {
    if (!row || typeof row !== 'object') continue;
    const rec = row as Record<string, unknown>;
    if (Array.isArray(rec.stories)) {
      for (const s of rec.stories) {
        if (s && typeof s === 'object') flat.push(s as Record<string, unknown>);
      }
      continue;
    }
    if (Array.isArray(rec.items)) {
      for (const s of rec.items) {
        if (s && typeof s === 'object') flat.push(s as Record<string, unknown>);
      }
      continue;
    }
    flat.push(rec);
  }
  return flat;
}