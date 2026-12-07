import EventModel from '../../models/event';
import { AppEvent } from '../../types';
import { CURATED_EVENT_IDS } from '../../seedData';
import {
  addDaysToYmd,
  formatYmdInBahia,
  isInLiveConfirmationWindow,
  LIVE_CONFIRMATION_WINDOW_MS,
} from '../../utils/eventSchedule';
import { isEphemeralEvent, sanitizeEventAttendeesForApi } from '../../utils/ephemeralEvents';
import { PUBLIC_EVENT_STATUS_INCLUDED } from '../../utils/publicEvents';
import { mapPublicEventsList } from './mapPublicEventsList';

export const LIVE_CONFIRMATION_CANDIDATES_DEFAULT_LIMIT = 30;
export const LIVE_CONFIRMATION_CANDIDATES_MAX_LIMIT = 50;
/** Teto de pré-busca no Mongo antes do filtro fino em memória (janela de 3h). */
export const LIVE_CONFIRMATION_CANDIDATES_PREFETCH_CAP = 200;

export const LIVE_CONFIRMATION_CANDIDATES_SELECT = [
  'id',
  'title',
  'neighborhood',
  'venueName',
  'goingCount',
  'date',
  'startTime',
  'endTime',
  'startDate',
  'status',
  'municipalityIbgeId',
  'municipalityName',
  'municipalityUf',
  'citySlug',
  'coordinates',
].join(' ');

export type LiveConfirmationCandidatesQuery = {
  page: number;
  limit: number;
  skip: number;
};

export function parseLiveConfirmationCandidatesQuery(
  query: Record<string, string | undefined>
): LiveConfirmationCandidatesQuery {
  const pageRaw = Number.parseInt(String(query.page ?? '1'), 10);
  const limitRaw = Number.parseInt(
    String(query.limit ?? LIVE_CONFIRMATION_CANDIDATES_DEFAULT_LIMIT),
    10
  );
  const page = Number.isFinite(pageRaw) ? Math.max(1, pageRaw) : 1;
  const limit = Number.isFinite(limitRaw)
    ? Math.min(LIVE_CONFIRMATION_CANDIDATES_MAX_LIMIT, Math.max(1, limitRaw))
    : LIVE_CONFIRMATION_CANDIDATES_DEFAULT_LIMIT;
  return { page, limit, skip: (page - 1) * limit };
}

export function buildLiveConfirmationCandidatesMongoFilter(now = new Date()): Record<string, unknown> {
  const windowStart = new Date(now.getTime() - LIVE_CONFIRMATION_WINDOW_MS);
  const todayYmd = formatYmdInBahia(now);
  const yesterdayYmd = addDaysToYmd(todayYmd, -1);

  return {
    status: {
      $in: PUBLIC_EVENT_STATUS_INCLUDED.filter((status) => status !== 'closed'),
    },
    id: { $nin: CURATED_EVENT_IDS },
    $or: [
      {
        startDate: { $gte: windowStart, $lte: now },
      },
      {
        $and: [
          { $or: [{ startDate: { $exists: false } }, { startDate: null }] },
          { date: { $in: [todayYmd, yesterdayYmd] } },
        ],
      },
    ],
  };
}

export type LiveConfirmationCandidatesResponse = {
  events: AppEvent[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
};

export async function listLiveConfirmationCandidates(
  userId: string | null,
  pagination: LiveConfirmationCandidatesQuery,
  now = new Date()
): Promise<LiveConfirmationCandidatesResponse> {
  const mongoFilter = buildLiveConfirmationCandidatesMongoFilter(now);

  const rows = await EventModel.find(mongoFilter)
    .select(LIVE_CONFIRMATION_CANDIDATES_SELECT)
    .sort({ startDate: -1, date: -1, startTime: -1, id: 1 })
    .limit(LIVE_CONFIRMATION_CANDIDATES_PREFETCH_CAP)
    .lean();

  const mapped = await mapPublicEventsList(rows as Record<string, unknown>[], userId);
  const candidates = mapped
    .filter((event) => isEphemeralEvent(event) && isInLiveConfirmationWindow(event, now))
    .map((event) => sanitizeEventAttendeesForApi(event));

  const total = candidates.length;
  const { page, limit, skip } = pagination;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const events = candidates.slice(skip, skip + limit);

  return { events, page, limit, total, totalPages };
}