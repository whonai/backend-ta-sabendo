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
  options?: { addParentData?: boolean; onlyPostsNewerThan?: string }
): Record<string, unknown> {
  const safeLimit = Number.isFinite(resultsLimit)
    ? Math.min(50, Math.max(1, Math.floor(resultsLimit)))
    : 1;
  const addParentData =
    options?.addParentData ?? (resultsType === 'posts' && process.env.APIFY_POSTS_ADD_PARENT_DATA !== 'false');
  const input: Record<string, unknown> = {
    directUrls: [profileDirectUrl(username)],
    resultsType,
    resultsLimit: safeLimit,
    addParentData,
  };
  const newerThan = options?.onlyPostsNewerThan?.trim();
  if (newerThan) {
    input.onlyPostsNewerThan = newerThan;
  }
  return input;
}

/** Janela da cron Radar IG (Apify `onlyPostsNewerThan`, ex. `4 days`). */
export function instagramRadarLookbackDays(): number {
  const n = Number(process.env.INSTAGRAM_RADAR_LOOKBACK_DAYS ?? '4');
  return Number.isFinite(n) && n > 0 ? Math.min(30, Math.floor(n)) : 4;
}

export function onlyPostsNewerThanFromLookbackDays(days: number): string {
  const safe = Number.isFinite(days) && days > 0 ? Math.floor(days) : instagramRadarLookbackDays();
  return `${safe} days`;
}

/** Limite de reels por @ na cron Radar IG (custo Apify). */
export function instagramRadarReelsLimit(): number {
  const n = Number(process.env.INSTAGRAM_RADAR_REELS_LIMIT ?? '3');
  return Number.isFinite(n) && n > 0 ? Math.min(30, Math.floor(n)) : 3;
}

/** Timeout run-sync Apify na cron Radar (menos espera se não houver mídia recente). */
export function apifyRadarRunSyncTimeoutSec(): number {
  const n = Number(process.env.APIFY_RADAR_RUN_SYNC_TIMEOUT_SEC ?? '90');
  return Number.isFinite(n) && n > 0 ? Math.min(900, Math.max(30, Math.floor(n))) : 90;
}

/** Limite de posts (pai) por @ na cron Radar IG — slides do carrossel expandem depois. */
export function instagramRadarPostsLimit(): number {
  const n = Number(process.env.INSTAGRAM_RADAR_POSTS_LIMIT ?? '5');
  return Number.isFinite(n) && n > 0 ? Math.min(30, Math.floor(n)) : 5;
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