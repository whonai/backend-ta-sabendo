import { assertApifyReadyForCollect, getApifyInstagramActorId } from '../apifyRuntimeStatus';
import {
  apifyRadarRunSyncTimeoutSec,
  buildInstagramScraperActorInput,
  buildInstagramScraperActorInputForPostUrl,
  defaultApifyPostsLimit,
  defaultApifyReelsLimit,
  defaultApifyStoriesLimit,
  usesInstagramScraperInputStyle,
} from '../apifyInstagramScraperInput';
import { parseInstagramPostUrl } from '../../services/instagram/parseInstagramPostUrl';
import {
  flattenApifyDatasetItems,
  mapApifyRowToStory,
  mapApifyRowsToPosts,
  mapApifyRowsToReels,
  filterMediaItemsByLookbackDays,
} from '../apifyMediaMapping';
import {
  InstagramAdapter,
  InstagramPostItem,
  InstagramProfileInfo,
  InstagramReelItem,
  InstagramSearchUserItem,
  InstagramStoryItem,
} from '../types';

const APIFY_BASE = 'https://api.apify.com/v2';
const DEFAULT_SYNC_TIMEOUT_SEC = 180;

function actorIdForUrl(actorId: string): string {
  return actorId.includes('/') ? actorId.replace('/', '~') : actorId;
}

function buildLegacyActorInput(username: string): Record<string, unknown> {
  const style = String(process.env.APIFY_INSTAGRAM_INPUT_STYLE || 'usernames')
    .trim()
    .toLowerCase();
  if (style === 'username') {
    return { username };
  }
  if (style === 'directurls' || style === 'direct_urls') {
    return { directUrls: [`https://www.instagram.com/stories/${username}/`] };
  }
  return { usernames: [username] };
}

type ApifyRunActorOptions = {
  /** Cron Radar IG — timeout mais curto quando onlyPostsNewerThan está ativo. */
  radarCollect?: boolean;
};

export class ApifyInstagramAdapter implements InstagramAdapter {
  private resolveSyncTimeoutSec(options?: ApifyRunActorOptions): number {
    if (options?.radarCollect) {
      return apifyRadarRunSyncTimeoutSec();
    }
    const timeoutSec = Number(process.env.APIFY_RUN_SYNC_TIMEOUT_SEC || DEFAULT_SYNC_TIMEOUT_SEC);
    return Number.isFinite(timeoutSec)
      ? Math.min(900, Math.max(30, timeoutSec))
      : DEFAULT_SYNC_TIMEOUT_SEC;
  }

  private async runActor(
    input: Record<string, unknown>,
    options?: ApifyRunActorOptions
  ): Promise<Record<string, unknown>[]> {
    assertApifyReadyForCollect();
    const token = process.env.APIFY_TOKEN!.trim();
    const actorId = getApifyInstagramActorId()!;
    const safeTimeout = this.resolveSyncTimeoutSec(options);

    const url =
      `${APIFY_BASE}/acts/${actorIdForUrl(actorId)}/run-sync-get-dataset-items` +
      `?token=${encodeURIComponent(token)}&timeout=${safeTimeout}`;

    const apifyStartedAt = Date.now();
    // eslint-disable-next-line no-console
    console.log(`[Instagram][Apify] Actor ${actorId} input=${JSON.stringify(input)}`);

    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });

    const text = await res.text();
    if (!res.ok) {
      throw new Error(`Apify HTTP ${res.status}: ${text.slice(0, 400) || res.statusText}`);
    }

    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error(`Apify retornou JSON inválido: ${text.slice(0, 200)}`);
    }

    const items = flattenApifyDatasetItems(data);
    // eslint-disable-next-line no-console
    console.log(
      `[Instagram][Apify] run-sync ok +${Date.now() - apifyStartedAt}ms rows=${items.length}`
    );
    return items;
  }

  private actorInputForStories(username: string, limit?: number): Record<string, unknown> {
    const clean = username.replace(/^@/, '').trim().toLowerCase();
    if (usesInstagramScraperInputStyle()) {
      return buildInstagramScraperActorInput(
        clean,
        'stories',
        limit ?? defaultApifyStoriesLimit()
      );
    }
    return buildLegacyActorInput(clean);
  }

  private actorInputForPosts(
    username: string,
    limit?: number,
    onlyPostsNewerThan?: string
  ): Record<string, unknown> {
    const clean = username.replace(/^@/, '').trim().toLowerCase();
    return buildInstagramScraperActorInput(clean, 'posts', limit ?? defaultApifyPostsLimit(), {
      onlyPostsNewerThan,
    });
  }

  private actorInputForReels(
    username: string,
    limit?: number,
    onlyPostsNewerThan?: string
  ): Record<string, unknown> {
    const clean = username.replace(/^@/, '').trim().toLowerCase();
    return buildInstagramScraperActorInput(clean, 'reels', limit ?? defaultApifyReelsLimit(), {
      onlyPostsNewerThan,
    });
  }

  async getStories(username: string, limit?: number): Promise<InstagramStoryItem[]> {
    const clean = username.replace(/^@/, '').trim().toLowerCase();
    const items = await this.runActor(this.actorInputForStories(clean, limit));
    const stories: InstagramStoryItem[] = [];
    for (const row of items) {
      const story = mapApifyRowToStory(row, clean);
      if (story) stories.push(story);
    }
    // eslint-disable-next-line no-console
    console.log(`[Instagram][Apify] ${stories.length} story/stories mapeados para @${clean}`);
    return stories;
  }

  async getProfile(username: string): Promise<InstagramProfileInfo> {
    return { username: username.replace(/^@/, '').toLowerCase() };
  }

  async fetchPostsBundle(
    username: string,
    limit?: number,
    options?: { onlyPostsNewerThan?: string; lookbackDaysForClientFilter?: number }
  ): Promise<{ rawRows: Record<string, unknown>[]; posts: InstagramPostItem[] }> {
    const clean = username.replace(/^@/, '').trim().toLowerCase();
    const items = await this.runActor(
      this.actorInputForPosts(clean, limit, options?.onlyPostsNewerThan),
      { radarCollect: Boolean(options?.onlyPostsNewerThan?.trim()) }
    );
    let posts = mapApifyRowsToPosts(items, clean);
    const lookback = options?.lookbackDaysForClientFilter;
    if (lookback != null && lookback > 0) {
      const before = posts.length;
      posts = filterMediaItemsByLookbackDays(posts, lookback);
      if (before !== posts.length) {
        // eslint-disable-next-line no-console
        console.log(
          `[Instagram][Apify] Filtro ${lookback}d: ${posts.length}/${before} slide(s) de post dentro da janela (@${clean})`
        );
      }
    }
    // eslint-disable-next-line no-console
    console.log(
      `[Instagram][Apify] ${posts.length} imagem(ns) de post(s) mapeadas para @${clean} (carrosséis expandidos)`
    );
    return { rawRows: items, posts };
  }

  async getPosts(
    username: string,
    limit?: number,
    options?: { onlyPostsNewerThan?: string; lookbackDaysForClientFilter?: number }
  ): Promise<InstagramPostItem[]> {
    const bundle = await this.fetchPostsBundle(username, limit, options);
    return bundle.posts;
  }

  async getReels(
    username: string,
    limit?: number,
    options?: { onlyPostsNewerThan?: string; lookbackDaysForClientFilter?: number }
  ): Promise<InstagramReelItem[]> {
    const clean = username.replace(/^@/, '').trim().toLowerCase();
    const items = await this.runActor(
      this.actorInputForReels(clean, limit, options?.onlyPostsNewerThan),
      { radarCollect: Boolean(options?.onlyPostsNewerThan?.trim()) }
    );
    let reels = mapApifyRowsToReels(items, clean);
    const lookback = options?.lookbackDaysForClientFilter;
    if (lookback != null && lookback > 0) {
      const before = reels.length;
      reels = filterMediaItemsByLookbackDays(reels, lookback);
      if (before !== reels.length) {
        // eslint-disable-next-line no-console
        console.log(
          `[Instagram][Apify] Filtro ${lookback}d: ${reels.length}/${before} reel(s) dentro da janela (@${clean})`
        );
      }
    }
    // eslint-disable-next-line no-console
    console.log(`[Instagram][Apify] ${reels.length} reel(s) mapeados para @${clean}`);
    return reels;
  }

  async fetchPostsBundleFromPostUrl(
    rawPostUrl: string
  ): Promise<{ rawRows: Record<string, unknown>[]; posts: InstagramPostItem[]; username: string }> {
    const parsed = parseInstagramPostUrl(rawPostUrl);
    if (!parsed) {
      throw new Error('URL de post/reel do Instagram inválida.');
    }
    const items = await this.runActor(
      buildInstagramScraperActorInputForPostUrl(parsed.canonicalUrl)
    );
    const fallbackUser = parsed.usernameHint ?? 'unknown';
    const posts = mapApifyRowsToPosts(items, fallbackUser);
    const username =
      posts[0]?.username?.replace(/^@/, '').toLowerCase() ||
      parsed.usernameHint ||
      fallbackUser;
    const normalizedPosts = posts.map((p) => ({ ...p, username, sourceUsername: username }));
    // eslint-disable-next-line no-console
    console.log(
      `[Instagram][Apify] Post direto ${parsed.shortcode}: ${normalizedPosts.length} slide(s) (@${username})`
    );
    return { rawRows: items, posts: normalizedPosts, username };
  }

  async fetchReelsBundleFromPostUrl(
    rawReelUrl: string
  ): Promise<{ rawRows: Record<string, unknown>[]; reels: InstagramReelItem[]; username: string }> {
    const parsed = parseInstagramPostUrl(rawReelUrl);
    if (!parsed) {
      throw new Error('URL de reel do Instagram inválida.');
    }
    const items = await this.runActor(
      buildInstagramScraperActorInputForPostUrl(parsed.canonicalUrl)
    );
    const fallbackUser = parsed.usernameHint ?? 'unknown';
    let reels = mapApifyRowsToReels(items, fallbackUser);
    if (reels.length === 0) {
      const posts = mapApifyRowsToPosts(items, fallbackUser);
      reels = posts
        .filter((p) => p.mediaType === 'video')
        .map((p) => ({
          mediaId: p.mediaId.startsWith('reel_') ? p.mediaId : `reel_${parsed.shortcode}`,
          username: p.username,
          sourceUsername: p.sourceUsername ?? p.username,
          videoUrl: p.mediaUrl,
          thumbnailUrl: p.thumbnailUrl,
          caption: p.caption,
          timestamp: p.timestamp,
          permalink: p.permalink ?? parsed.canonicalUrl,
        }));
    }
    const username =
      reels[0]?.username?.replace(/^@/, '').toLowerCase() ||
      parsed.usernameHint ||
      fallbackUser;
    const normalizedReels = reels.map((r) => ({ ...r, username, sourceUsername: username }));
    // eslint-disable-next-line no-console
    console.log(
      `[Instagram][Apify] Reel direto ${parsed.shortcode}: ${normalizedReels.length} vídeo(s) (@${username})`
    );
    return { rawRows: items, reels: normalizedReels, username };
  }

  async searchUsers(_query: string, _limit?: number): Promise<InstagramSearchUserItem[]> {
    return [];
  }
}