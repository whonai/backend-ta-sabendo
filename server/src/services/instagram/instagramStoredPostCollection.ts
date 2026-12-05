import EventModel from '../../models/event';
import InstagramStoryModel from '../../models/instagramStory';
import { formatYmdInBahia } from '../../utils/eventSchedule';
import { parentPostKey } from './instagramPostGroupKey';
import { findInstagramSourceEventsForDay } from './instagramSourceEventsToday';
import { parseInstagramPostUrl } from './parseInstagramPostUrl';

export type ApifyCollectGateSnapshot = {
  blocked: boolean;
  username: string;
  /** Dia civil (Bahia) em que a coleta foi persistida — bloqueio vale só neste dia. */
  dayYmd: string;
  postKey: string;
  slidesInGroup: number;
  mediaIds: string[];
  linkedEventIds: string[];
  /** Eventos ligados ao post (por sourceMediaId / @). */
  relatedEventCount: number;
  message: string;
};

function isOnDay(iso: unknown, dayYmd: string): boolean {
  return typeof iso === 'string' && iso.trim().length > 0 && iso.startsWith(dayYmd);
}

/** Só conta a primeira persistência do slide — reprocessar Gemini não simula “coletou de novo hoje”. */
function rowCollectedOnDay(row: Record<string, unknown>, dayYmd: string): boolean {
  return isOnDay(row.createdAt, dayYmd);
}

function normalizeUsername(raw: string): string {
  return raw.trim().replace(/^@+/, '').toLowerCase();
}

function groupLatestPostRows(
  rows: Record<string, unknown>[]
): { postKey: string; groupRows: Record<string, unknown>[] } | null {
  if (rows.length === 0) return null;

  const groups = new Map<string, Record<string, unknown>[]>();
  for (const row of rows) {
    const key = parentPostKey(String(row.instagramMediaId));
    const list = groups.get(key) ?? [];
    list.push(row);
    groups.set(key, list);
  }

  let bestKey = '';
  let bestTs = '';
  for (const [key, list] of groups) {
    const ts = String(list[0]?.timestamp ?? list[0]?.updatedAt ?? list[0]?.createdAt ?? '');
    if (!bestKey || ts > bestTs) {
      bestKey = key;
      bestTs = ts;
    }
  }

  const groupRows = (groups.get(bestKey) ?? []).sort((a, b) =>
    String(a.instagramMediaId).localeCompare(String(b.instagramMediaId))
  );
  return { postKey: bestKey, groupRows };
}

export async function findStoredPostCollectionGate(
  rawUsername: string,
  dayYmd: string = formatYmdInBahia()
): Promise<ApifyCollectGateSnapshot | null> {
  const username = normalizeUsername(rawUsername);
  if (!username) return null;

  const rows = (await InstagramStoryModel.find({ username })
    .sort({ timestamp: -1, updatedAt: -1 })
    .limit(120)
    .lean()) as Record<string, unknown>[];

  const rowsToday = rows.filter((r) => rowCollectedOnDay(r, dayYmd));

  let grouped = groupLatestPostRows(rowsToday);

  if (!grouped) {
    const eventsToday = await findInstagramSourceEventsForDay(username, dayYmd);
    if (eventsToday.total === 0) return null;

    const message = `Já existem ${eventsToday.total} evento(s) gerados hoje (${dayYmd}) para @${username}. Amanhã nova coleta Apify libera sozinha; hoje use Revisar ou a lixeira se quiser coletar de novo.`;
    return {
      blocked: true,
      username,
      dayYmd,
      postKey: 'events_only',
      slidesInGroup: 0,
      mediaIds: [],
      linkedEventIds: eventsToday.items.map((i) => i.id),
      relatedEventCount: eventsToday.total,
      message,
    };
  }

  const { postKey, groupRows } = grouped;
  const mediaIds = groupRows.map((r) => String(r.instagramMediaId)).filter(Boolean);
  const linkedEventIds = [
    ...new Set(groupRows.map((r) => String(r.linkedEventId ?? '')).filter(Boolean)),
  ];

  const relatedEvents = await EventModel.find({
    $or: [
      { id: { $in: linkedEventIds } },
      { sourceMediaId: { $in: mediaIds } },
      { sourceInstagramUsername: username, sourceMediaId: { $in: mediaIds } },
    ],
  })
    .select('id')
    .lean();

  const relatedEventIds = [
    ...new Set(relatedEvents.map((e) => String((e as Record<string, unknown>).id)).filter(Boolean)),
  ];
  const relatedEventCount = relatedEventIds.length;

  const message = `Já existe coleta Apify hoje (${dayYmd}) para @${username} (${groupRows.length} slide(s)). Amanhã você coleta de novo sem lixeira; hoje use Revisar ou apague na lixeira para repetir Apify.`;

  return {
    blocked: true,
    username,
    dayYmd,
    postKey,
    slidesInGroup: groupRows.length,
    mediaIds,
    linkedEventIds: relatedEventIds.length > 0 ? relatedEventIds : linkedEventIds,
    relatedEventCount: Math.max(relatedEventCount, linkedEventIds.length),
    message,
  };
}

export class ApifyCollectBlockedError extends Error {
  readonly code = 'apify_collect_blocked_stored_collection';
  readonly gate: ApifyCollectGateSnapshot;

  constructor(gate: ApifyCollectGateSnapshot) {
    super(gate.message);
    this.name = 'ApifyCollectBlockedError';
    this.gate = gate;
  }
}

async function findStoredPostGateByShortcodeToday(
  shortcode: string,
  usernameHint: string | undefined,
  dayYmd: string = formatYmdInBahia()
): Promise<ApifyCollectGateSnapshot | null> {
  const filter: Record<string, unknown> = {};
  if (usernameHint) {
    filter.username = usernameHint.trim().replace(/^@+/, '').toLowerCase();
  }
  const rows = (await InstagramStoryModel.find(filter)
    .sort({ updatedAt: -1 })
    .limit(200)
    .lean()) as Record<string, unknown>[];

  const matching = rows.filter((r) => {
    if (!rowCollectedOnDay(r, dayYmd)) return false;
    const permalink = String(r.permalink ?? '');
    const mediaId = String(r.instagramMediaId ?? '');
    return permalink.includes(shortcode) || mediaId.includes(shortcode);
  });

  if (matching.length === 0) return null;

  const grouped = groupLatestPostRows(matching);
  if (!grouped) return null;

  const username =
    usernameHint?.trim().replace(/^@+/, '').toLowerCase() ||
    String(grouped.groupRows[0]?.username ?? '').replace(/^@+/, '').toLowerCase();

  const mediaIds = grouped.groupRows.map((r) => String(r.instagramMediaId)).filter(Boolean);
  const message = `Este post (${shortcode}) já foi coletado hoje (${dayYmd}). Use Revisar ou a lixeira para repetir Apify no mesmo dia.`;

  return {
    blocked: true,
    username: username || 'unknown',
    dayYmd,
    postKey: `post:${shortcode}`,
    slidesInGroup: grouped.groupRows.length,
    mediaIds,
    linkedEventIds: [],
    relatedEventCount: 0,
    message,
  };
}

export async function assertApifyCollectAllowed(
  rawUsername: string | undefined,
  options?: { postUrl?: string }
): Promise<void> {
  const postUrl = options?.postUrl?.trim();
  if (postUrl) {
    const parsed = parseInstagramPostUrl(postUrl);
    if (parsed) {
      const byPost = await findStoredPostGateByShortcodeToday(
        parsed.shortcode,
        parsed.usernameHint ?? rawUsername
      );
      if (byPost?.blocked) {
        throw new ApifyCollectBlockedError(byPost);
      }
    }
  }

  const username = rawUsername?.trim().replace(/^@+/, '').toLowerCase();
  if (!username) return;

  const gate = await findStoredPostCollectionGate(username);
  if (gate?.blocked) {
    throw new ApifyCollectBlockedError(gate);
  }
}

export async function purgeStoredPostCollection(rawUsername: string): Promise<{
  username: string;
  deletedStories: number;
  deletedEvents: number;
  mediaIds: string[];
  eventIds: string[];
}> {
  const username = normalizeUsername(rawUsername);
  const gate = await findStoredPostCollectionGate(username);
  if (!gate) {
    return { username, deletedStories: 0, deletedEvents: 0, mediaIds: [], eventIds: [] };
  }

  const mediaIds = gate.mediaIds;
  const eventIds = [
    ...new Set([
      ...gate.linkedEventIds,
      ...(
        await EventModel.find({
          $or: [
            { sourceMediaId: { $in: mediaIds } },
            { sourceInstagramUsername: username, sourceMediaId: { $in: mediaIds } },
          ],
        })
          .select('id')
          .lean()
      ).map((e) => String((e as Record<string, unknown>).id)),
    ]),
  ].filter(Boolean);

  const storyDel =
    mediaIds.length > 0
      ? await InstagramStoryModel.deleteMany({
          username,
          instagramMediaId: { $in: mediaIds },
        })
      : { deletedCount: 0 };
  let deletedEvents = 0;
  if (eventIds.length > 0) {
    const evDel = await EventModel.deleteMany({ id: { $in: eventIds } });
    deletedEvents = evDel.deletedCount ?? 0;
  }

  return {
    username,
    deletedStories: storyDel.deletedCount ?? 0,
    deletedEvents,
    mediaIds,
    eventIds,
  };
}