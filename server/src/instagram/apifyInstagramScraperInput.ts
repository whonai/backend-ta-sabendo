/** Input do actor Store `apify/instagram-scraper` (directUrls + resultsType). */

export type ApifyInstagramScraperResultsType = 'stories' | 'posts' | 'reels';

const DEFAULT_PROFILE_BASE_URL = 'https://www.instagram.com';

export function profileDirectUrl(username: string): string {
  const clean = username.replace(/^@/, '').trim().toLowerCase();
  return `${DEFAULT_PROFILE_BASE_URL}/${clean}/`;
}

export function usesInstagramScraperInputStyle(): boolean {
  const style = String(process.env.APIFY_INSTAGRAM_INPUT_STYLE || 'usernames')
    .trim()
    .toLowerCase();
  return (
    style === 'scraper' ||
    style === 'instagram_scraper' ||
    style === 'directurls' ||
    style === 'direct_urls'
  );
}

/** Um post/reel específico (directUrls), não o perfil inteiro. */
export function buildInstagramScraperActorInputForPostUrl(
  postUrl: string,
  options?: { addParentData?: boolean }
): Record<string, unknown> {
  return {
    directUrls: [postUrl],
    resultsType: 'posts',
    resultsLimit: 1,
    addParentData: options?.addParentData ?? true,
  };
}

export function buildInstagramScraperActorInput(
  username: string,
  resultsType: ApifyInstagramScraperResultsType,
  resultsLimit: number,
  options?: { addParentData?: boolean }
): Record<string, unknown> {
  const safeLimit = Number.isFinite(resultsLimit)
    ? Math.min(50, Math.max(1, Math.floor(resultsLimit)))
    : 1;
  const addParentData =
    options?.addParentData ?? (resultsType === 'posts' && process.env.APIFY_POSTS_ADD_PARENT_DATA !== 'false');
  return {
    directUrls: [profileDirectUrl(username)],
    resultsType,
    resultsLimit: safeLimit,
    addParentData,
  };
}

export function defaultApifyStoriesLimit(): number {
  const n = Number(process.env.APIFY_INSTAGRAM_STORIES_LIMIT || process.env.APIFY_RESULTS_LIMIT || 10);
  return Number.isFinite(n) ? Math.min(50, Math.max(1, n)) : 10;
}

export function defaultApifyPostsLimit(): number {
  const n = Number(process.env.APIFY_INSTAGRAM_POSTS_LIMIT || 5);
  return Number.isFinite(n) ? Math.min(50, Math.max(1, n)) : 5;
}

export function defaultApifyReelsLimit(): number {
  const n = Number(process.env.APIFY_INSTAGRAM_REELS_LIMIT || 5);
  return Number.isFinite(n) ? Math.min(50, Math.max(1, n)) : 5;
}