import EventModel from '../../models/event';
import type { CollectionCycleSummary } from './collectionCycleTypes';
import { InstagramCollectorService } from './InstagramCollectorService';
import { InstagramReelsApifyGeminiCollectService } from './instagramReelsApifyGeminiCollectService';
import { assertApifyCollectAllowed, ApifyCollectBlockedError } from './instagramStoredPostCollection';
import {
  resolveInstagramRadarUrlCollectPresentation,
  validateInstagramRadarMediaUrl,
  type InstagramRadarUrlResultStatus,
} from './instagramRadarUrlCollectPresentation';

export type InstagramRadarUrlCollectEventDto = {
  id: string;
  status: string;
  title: string;
  date: string;
  startTime: string;
  endTime?: string;
  venueName: string;
  address?: string;
  neighborhood?: string;
  extractionConfidence?: number;
};

export type InstagramRadarUrlCollectResponse = {
  success: boolean;
  code: string;
  message: string;
  mediaKind: 'reel' | 'post';
  canonicalUrl: string;
  shortcode: string;
  username?: string;
  resultStatus: InstagramRadarUrlResultStatus;
  discardReason?: string;
  events: InstagramRadarUrlCollectEventDto[];
  summary: CollectionCycleSummary;
};

export { validateInstagramRadarMediaUrl, resolveInstagramRadarUrlCollectPresentation };

function eventRowToDto(row: Record<string, unknown>): InstagramRadarUrlCollectEventDto {
  return {
    id: String(row.id || ''),
    status: String(row.status || 'unknown'),
    title: String(row.title || ''),
    date: String(row.date || ''),
    startTime: String(row.startTime || ''),
    endTime: row.endTime ? String(row.endTime) : undefined,
    venueName: String(row.venueName || ''),
    address: row.address ? String(row.address) : undefined,
    neighborhood: row.neighborhood ? String(row.neighborhood) : undefined,
    extractionConfidence:
      row.extractionConfidence != null && row.extractionConfidence !== ''
        ? Number(row.extractionConfidence)
        : undefined,
  };
}

async function loadEventsForSummary(summary: CollectionCycleSummary): Promise<InstagramRadarUrlCollectEventDto[]> {
  const ids = [...new Set(summary.createdPendingEventIds.map((id) => String(id).trim()).filter(Boolean))];
  if (ids.length === 0) return [];

  const rows = await EventModel.find({ id: { $in: ids } }).lean();
  const byId = new Map(
    rows.map((r) => [String((r as { id?: string }).id), r as Record<string, unknown>])
  );
  return ids.map((id) => {
    const row = byId.get(id);
    return row
      ? eventRowToDto(row)
      : {
          id,
          status: 'missing',
          title: '',
          date: '',
          startTime: '',
          venueName: '',
        };
  });
}

export type InstagramRadarCollectByUrlOptions = {
  /** Reprocessa mídia já coletada (exceto quando já há evento vinculado). */
  forceReprocess?: boolean;
};

export async function runInstagramRadarCollectByUrl(
  rawUrl: string,
  options?: InstagramRadarCollectByUrlOptions
): Promise<InstagramRadarUrlCollectResponse> {
  const validation = validateInstagramRadarMediaUrl(rawUrl);
  if (!validation.ok) {
    const err = new Error(validation.message) as Error & { code?: string };
    err.code = validation.code;
    throw err;
  }

  const { parsed, mediaKind } = validation;
  const usernameHint = parsed.usernameHint?.replace(/^@/, '').toLowerCase();

  try {
    await assertApifyCollectAllowed(usernameHint, { postUrl: parsed.canonicalUrl });
  } catch (err: unknown) {
    if (err instanceof ApifyCollectBlockedError) {
      const blocked = new Error(err.message) as Error & { code?: string; gate?: unknown; httpStatus?: number };
      blocked.code = err.code;
      blocked.gate = err.gate;
      blocked.httpStatus = 409;
      throw blocked;
    }
    throw err;
  }

  let summary: CollectionCycleSummary;

  if (mediaKind === 'reel') {
    const collector = InstagramReelsApifyGeminiCollectService.create();
    summary = await collector.run({
      username: usernameHint ?? '',
      instagramReelUrl: parsed.canonicalUrl,
      maxReelsPerRun: 1,
      apifyResultsLimit: 1,
    });
  } else {
    const collector = InstagramCollectorService.createForApifyGemini('posts');
    summary = await collector.runCollectionCycle({
      username: usernameHint,
      instagramPostUrl: parsed.canonicalUrl,
      maxStoriesPerRun: 20,
      apifyResultsLimit: 20,
      forceReprocess: options?.forceReprocess === true,
    });
  }

  const presentation = resolveInstagramRadarUrlCollectPresentation(summary, mediaKind);
  const events = await loadEventsForSummary(summary);

  const topStatus = events[0]?.status;
  let resultStatus = presentation.resultStatus;
  if (events.length > 0 && topStatus === 'published') {
    resultStatus = 'published';
  } else if (events.length > 0 && topStatus === 'rejected') {
    resultStatus = 'rejected';
  } else if (events.length > 0 && topStatus === 'pending') {
    resultStatus = 'pending';
  }

  return {
    ...presentation,
    resultStatus,
    mediaKind,
    canonicalUrl: parsed.canonicalUrl,
    shortcode: parsed.shortcode,
    username: summary.targetUsername ?? usernameHint,
    events,
    summary,
  };
}