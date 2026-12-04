import { assertApifyReadyForCollect, getApifyInstagramActorId } from '../apifyRuntimeStatus';
import {
  InstagramAdapter,
  InstagramPostItem,
  InstagramProfileInfo,
  InstagramSearchUserItem,
  InstagramStoryItem,
} from '../types';

const APIFY_BASE = 'https://api.apify.com/v2';
const DEFAULT_SYNC_TIMEOUT_SEC = 180;

function actorIdForUrl(actorId: string): string {
  return actorId.includes('/') ? actorId.replace('/', '~') : actorId;
}

function buildActorInput(username: string): Record<string, unknown> {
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

function mapItemToStory(
  raw: Record<string, unknown>,
  fallbackUsername: string
): InstagramStoryItem | null {
  const username = String(
    raw.username ?? raw.ownerUsername ?? raw.userName ?? fallbackUsername
  )
    .replace(/^@/, '')
    .toLowerCase();
  const mediaId = String(
    raw.mediaId ?? raw.id ?? raw.pk ?? raw.shortCode ?? raw.code ?? ''
  ).trim();
  const mediaUrl = String(
    raw.mediaUrl ?? raw.videoUrl ?? raw.displayUrl ?? raw.imageUrl ?? raw.url ?? ''
  ).trim();
  if (!mediaId || !mediaUrl) return null;

  const typeRaw = String(raw.mediaType ?? raw.type ?? raw.__typename ?? '').toLowerCase();
  const mediaType =
    typeRaw.includes('video') || Boolean(raw.videoUrl) ? 'video' : ('image' as const);

  const timestamp =
    String(raw.timestamp ?? raw.takenAt ?? raw.createdAt ?? raw.taken_at ?? '') ||
    new Date().toISOString();

  return {
    mediaId,
    username,
    mediaType,
    mediaUrl,
    thumbnailUrl: raw.thumbnailUrl ? String(raw.thumbnailUrl) : undefined,
    timestamp,
    permalink: raw.permalink ? String(raw.permalink) : undefined,
  };
}

function flattenDatasetItems(dataset: unknown): Record<string, unknown>[] {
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

export class ApifyInstagramAdapter implements InstagramAdapter {
  private async runActorForUsername(username: string): Promise<Record<string, unknown>[]> {
    assertApifyReadyForCollect();
    const token = process.env.APIFY_TOKEN!.trim();
    const actorId = getApifyInstagramActorId()!;
    const timeoutSec = Number(process.env.APIFY_RUN_SYNC_TIMEOUT_SEC || DEFAULT_SYNC_TIMEOUT_SEC);
    const safeTimeout = Number.isFinite(timeoutSec)
      ? Math.min(900, Math.max(30, timeoutSec))
      : DEFAULT_SYNC_TIMEOUT_SEC;

    const url =
      `${APIFY_BASE}/acts/${actorIdForUrl(actorId)}/run-sync-get-dataset-items` +
      `?token=${encodeURIComponent(token)}&timeout=${safeTimeout}`;

    const input = buildActorInput(username.replace(/^@/, '').toLowerCase());
    // eslint-disable-next-line no-console
    console.log(`[Instagram][Apify] Actor ${actorId} input=${JSON.stringify(input)}`);

    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });

    const text = await res.text();
    if (!res.ok) {
      throw new Error(
        `Apify HTTP ${res.status}: ${text.slice(0, 400) || res.statusText}`
      );
    }

    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error(`Apify retornou JSON inválido: ${text.slice(0, 200)}`);
    }

    return flattenDatasetItems(data);
  }

  async getStories(username: string): Promise<InstagramStoryItem[]> {
    const clean = username.replace(/^@/, '').trim().toLowerCase();
    const items = await this.runActorForUsername(clean);
    const stories: InstagramStoryItem[] = [];
    for (const row of items) {
      const story = mapItemToStory(row, clean);
      if (story) stories.push(story);
    }
    // eslint-disable-next-line no-console
    console.log(`[Instagram][Apify] ${stories.length} story/stories mapeados para @${clean}`);
    return stories;
  }

  async getProfile(username: string): Promise<InstagramProfileInfo> {
    return { username: username.replace(/^@/, '').toLowerCase() };
  }

  async getPosts(_username: string, _limit?: number): Promise<InstagramPostItem[]> {
    return [];
  }

  async searchUsers(_query: string, _limit?: number): Promise<InstagramSearchUserItem[]> {
    return [];
  }
}