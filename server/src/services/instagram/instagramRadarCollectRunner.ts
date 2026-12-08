import InstagramRadarProfileModel from '../../models/instagramRadarProfile';
import { InstagramReelsApifyGeminiCollectService } from './instagramReelsApifyGeminiCollectService';
import { emptyCollectionSummary, type CollectionCycleSummary } from './collectionCycleTypes';
import { parseInstagramTestHandlesEnv } from './normalizeInstagramRadarHandle';
import {
  instagramRadarLookbackDays,
  instagramRadarReelsLimit,
  onlyPostsNewerThanFromLookbackDays,
} from '../../instagram/apifyInstagramScraperInput';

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

function reelsApifyLimit(): number {
  return instagramRadarReelsLimit();
}

function isEmptyRadarRun(summary: CollectionCycleSummary): boolean {
  return summary.pendingEventsCreated === 0;
}

async function recordRadarRunAfterSummary(
  profileId: string,
  summary: CollectionCycleSummary
): Promise<{ emptyRun: boolean; autoPaused: boolean }> {
  const emptyRun = isEmptyRadarRun(summary);
  const now = new Date();
  const row = await InstagramRadarProfileModel.findOne({ id: profileId }).lean();
  if (!row) {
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
}> {
  const envHandles = parseInstagramTestHandlesEnv(process.env.INSTAGRAM_TEST_HANDLES);
  if (envHandles.length > 0) {
    return {
      handles: envHandles,
      profiles: envHandles.map((handle) => ({ id: `env:${handle}`, handle })),
      fromEnvOverride: true,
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
  };
}

export async function runInstagramRadarCollectBatch(): Promise<InstagramRadarBatchSummary> {
  const { handles, profiles, fromEnvOverride } = await resolveInstagramRadarHandlesForCollect();
  const limit = reelsApifyLimit();
  const collector = InstagramReelsApifyGeminiCollectService.create();
  const results: InstagramRadarProfileRunResult[] = [];

  for (const profile of profiles) {
    const { handle, id: profileId } = profile;
    // eslint-disable-next-line no-console
    console.log(`[Instagram][Radar] Coletando reels @${handle} (limit=${limit})…`);

    try {
      const lookbackDays = instagramRadarLookbackDays();
      const summary = await collector.run({
        username: handle,
        maxReelsPerRun: limit,
        apifyResultsLimit: limit,
        apifyOnlyPostsNewerThan: onlyPostsNewerThanFromLookbackDays(lookbackDays),
        apifyLookbackDays: lookbackDays,
      });
      const eventsCreated = summary.pendingEventsCreated;
      let emptyRun = isEmptyRadarRun(summary);
      let autoPaused = false;

      if (!fromEnvOverride) {
        const recorded = await recordRadarRunAfterSummary(profileId, summary);
        emptyRun = recorded.emptyRun;
        autoPaused = recorded.autoPaused;
        if (autoPaused) {
          // eslint-disable-next-line no-console
          console.log(
            `[Instagram][Radar] @${handle} pausado após ${maxConsecutiveEmptyRuns()} rodadas sem eventos.`
          );
        }
      }

      results.push({
        handle,
        profileId,
        summary,
        eventsCreated,
        emptyRun,
        autoPaused,
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      // eslint-disable-next-line no-console
      console.error(`[Instagram][Radar] Falha @${handle}: ${message}`);
      if (!fromEnvOverride) {
        const now = new Date();
        await InstagramRadarProfileModel.updateOne(
          { id: profileId },
          { lastScrapedAt: now, updatedAt: now }
        );
      }
      const failedSummary = emptyCollectionSummary();
      failedSummary.profilesActive = 1;
      failedSummary.profilesFailed = 1;
      failedSummary.lastProfileError = message;
      results.push({
        handle,
        profileId,
        summary: failedSummary,
        eventsCreated: 0,
        emptyRun: true,
        autoPaused: false,
      });
    }
  }

  return {
    handles,
    fromEnvOverride,
    results,
    profilesSkippedInactive: 0,
  };
}