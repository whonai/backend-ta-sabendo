import InstagramRadarProfileModel from '../../models/instagramRadarProfile';
import { InstagramReelsApifyGeminiCollectService } from './instagramReelsApifyGeminiCollectService';
import { InstagramPostsApifyGeminiCollectService } from './instagramPostsApifyGeminiCollectService';
import {
  emptyCollectionSummary,
  mergeCollectionCycleSummaries,
  type CollectionCycleSummary,
} from './collectionCycleTypes';
import { resolveInstagramRadarProfileCollectGate } from './instagramUrlQueueInput';
import {
  instagramRadarLookbackDays,
  instagramRadarPostsLimit,
  instagramRadarReelsLimit,
  onlyPostsNewerThanFromLookbackDays,
} from '../../instagram/apifyInstagramScraperInput';
import { instagramRadarIgnoreCache } from './instagramRadarIgnoreCache';

export type InstagramRadarProfileRunResult = {
  handle: string;
  profileId: string;
  summary: CollectionCycleSummary;
  eventsCreated: number;
  emptyRun: boolean;
  autoPaused: boolean;
};

export type InstagramRadarBatchSummary = {
  handles: string[];
  fromEnvOverride: boolean;
  results: InstagramRadarProfileRunResult[];
  profilesSkippedInactive: number;
};

function maxConsecutiveEmptyRuns(): number {
  const raw = Number(process.env.INSTAGRAM_RADAR_MAX_CONSECUTIVE_EMPTY_RUNS ?? '6');
  return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 6;
}

function isEmptyRadarRun(summary: CollectionCycleSummary): boolean {
  return summary.pendingEventsCreated === 0;
}

async function recordRadarRunAfterSummary(
  profileId: string,
  summary: CollectionCycleSummary
): Promise<{ emptyRun: boolean; autoPaused: boolean }> {
  const emptyRun = isEmptyRadarRun(summary);
  const hadError = summary.profilesFailed > 0;
  const now = new Date();
  const row = await InstagramRadarProfileModel.findOne({ id: profileId }).lean();
  if (!row) {
    return { emptyRun, autoPaused: false };
  }

  // Se houve erro técnico (Apify/Gemini), mantém o contador anterior sem penalizar o perfil
  if (hadError) {
    await InstagramRadarProfileModel.updateOne(
      { id: profileId },
      {
        lastScrapedAt: now,
        updatedAt: now,
      }
    );
    return { emptyRun, autoPaused: false };
  }

  const prevEmpty = Number((row as Record<string, unknown>).consecutiveEmptyRuns ?? 0);
  const nextEmpty = emptyRun ? prevEmpty + 1 : 0;
  const limit = maxConsecutiveEmptyRuns();
  const shouldPause = nextEmpty >= limit;

  await InstagramRadarProfileModel.updateOne(
    { id: profileId },
    {
      lastScrapedAt: now,
      consecutiveEmptyRuns: nextEmpty,
      ...(shouldPause ? { active: false } : {}),
      updatedAt: now,
    }
  );

  return { emptyRun, autoPaused: shouldPause };
}

export async function resolveInstagramRadarHandlesForCollect(): Promise<{
  handles: string[];
  profiles: { id: string; handle: string }[];
  fromEnvOverride: boolean;
  skippedForUrlsOnly: boolean;
}> {
  const gate = resolveInstagramRadarProfileCollectGate(process.env);
  if (gate.skipProfiles) {
    return {
      handles: [],
      profiles: [],
      fromEnvOverride: false,
      skippedForUrlsOnly: true,
    };
  }

  if (gate.envHandles.length > 0) {
    return {
      handles: gate.envHandles,
      profiles: gate.envHandles.map((handle) => ({ id: `env:${handle}`, handle })),
      fromEnvOverride: gate.fromEnvOverride,
      skippedForUrlsOnly: false,
    };
  }

  const rows = await InstagramRadarProfileModel.find({ active: true })
    .sort({ createdAt: -1 })
    .lean();

  const profiles = rows
    .map((raw) => {
      const row = raw as Record<string, unknown>;
      const id = String(row.id ?? '').trim();
      const handle = String(row.handle ?? '')
        .replace(/^@+/, '')
        .toLowerCase();
      if (!id || !handle) return null;
      return { id, handle };
    })
    .filter((p): p is { id: string; handle: string } => p != null);

  return {
    handles: profiles.map((p) => p.handle),
    profiles,
    fromEnvOverride: false,
    skippedForUrlsOnly: false,
  };
}

export async function runInstagramRadarCollectBatch(): Promise<InstagramRadarBatchSummary> {
  if (instagramRadarIgnoreCache()) {
    // eslint-disable-next-line no-console
    console.log(
      '[Instagram][Radar] INSTAGRAM_RADAR_IGNORE_CACHE=true — duplicatas de mídia/evento serão reprocessadas (upsert).'
    );
  }
  const resolved = await resolveInstagramRadarHandlesForCollect();
  const { handles, profiles, fromEnvOverride, skippedForUrlsOnly } = resolved;
  if (skippedForUrlsOnly) {
    // eslint-disable-next-line no-console
    console.log(
      '[Instagram][Radar] INSTAGRAM_RADAR_OVERRIDE_URLS preenchido — varredura de perfis omitida (modo URLs exclusivas).'
    );
  }
  const reelsLimit = instagramRadarReelsLimit();
  const postsLimit = instagramRadarPostsLimit();
  const reelsCollector = InstagramReelsApifyGeminiCollectService.create();
  const postsCollector = InstagramPostsApifyGeminiCollectService.create();
  const results: InstagramRadarProfileRunResult[] = [];

  for (const profile of profiles) {
    const { handle, id: profileId } = profile;
    const lookbackDays = instagramRadarLookbackDays();
    const newerThan = onlyPostsNewerThanFromLookbackDays(lookbackDays);
    const sharedDedupeKeys = new Set<string>();

    let merged = emptyCollectionSummary();
    merged.profilesActive = 1;
    merged.targetUsername = handle;
    let reelsFromApi = 0;
    let postsSlidesFromApi = 0;

    // eslint-disable-next-line no-console
    console.log(
      `[Instagram][Radar] @${handle} — 1/2 reels (limit=${reelsLimit}, lookback=${lookbackDays}d)…`
    );
    try {
      const reelsSummary = await reelsCollector.run({
        username: handle,
        maxReelsPerRun: reelsLimit,
        apifyResultsLimit: reelsLimit,
        apifyOnlyPostsNewerThan: newerThan,
        apifyLookbackDays: lookbackDays,
        sharedDedupeKeys,
        ingestOrigin: 'instagram-radar',
      });
      reelsFromApi = reelsSummary.storiesFromApi;
      merged = mergeCollectionCycleSummaries(merged, reelsSummary);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      merged.profilesFailed += 1;
      merged.lastProfileError = message;
      // eslint-disable-next-line no-console
      console.error(`[Instagram][Radar] Falha reels @${handle}: ${message}`);
    }

    // eslint-disable-next-line no-console
    console.log(
      `[Instagram][Radar] @${handle} — 2/2 posts (limit=${postsLimit}, lookback=${lookbackDays}d)…`
    );
    try {
      const postsSummary = await postsCollector.run({
        username: handle,
        maxPostsPerRun: postsLimit,
        apifyResultsLimit: postsLimit,
        apifyOnlyPostsNewerThan: newerThan,
        apifyLookbackDays: lookbackDays,
        sharedDedupeKeys,
        ingestOrigin: 'instagram-radar',
      });
      postsSlidesFromApi = postsSummary.storiesFromApi;
      merged = mergeCollectionCycleSummaries(merged, postsSummary);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      merged.profilesFailed += 1;
      merged.lastProfileError = merged.lastProfileError
        ? `${merged.lastProfileError} | posts: ${message}`
        : message;
      // eslint-disable-next-line no-console
      console.error(`[Instagram][Radar] Falha posts @${handle}: ${message}`);
    }

    const eventsCreated = merged.pendingEventsCreated;
    let emptyRun = isEmptyRadarRun(merged);
    let autoPaused = false;

    if (!fromEnvOverride) {
      const recorded = await recordRadarRunAfterSummary(profileId, merged);
      emptyRun = recorded.emptyRun;
      autoPaused = recorded.autoPaused;
      if (autoPaused) {
        // eslint-disable-next-line no-console
        console.log(
          `[Instagram][Radar] @${handle} pausado após ${maxConsecutiveEmptyRuns()} rodadas sem eventos.`
        );
      }
    }

    const reelMeta = merged.reelsGemini;
    const postMeta = merged.apifyGemini;
    // eslint-disable-next-line no-console
    console.log(
      `[Instagram][Radar] @${handle} resumo: eventos=${eventsCreated}` +
        ` | reels api=${reelsFromApi || reelMeta?.reelsFromApi || 0} já_banco=${reelMeta?.reelsSkippedAlreadyKnown ?? 0}` +
        ` peneira_lote=${reelMeta?.reelsSkippedDedupeInBatch ?? 0}` +
        ` | posts api=${postsSlidesFromApi} já_banco=${postMeta?.postsSkippedAlreadyKnown ?? 0}` +
        ` peneira_lote=${postMeta?.postsSkippedDedupeInBatch ?? 0}`
    );

    results.push({
      handle,
      profileId,
      summary: merged,
      eventsCreated,
      emptyRun,
      autoPaused,
    });
  }

  return {
    handles,
    fromEnvOverride,
    results,
    profilesSkippedInactive: 0,
  };
}
//Ele busca os perfis através do model InstagramRadarProfileModel (que, pelo padrão do Mongoose, aponta para a collection instagramradarprofiles no MongoDB