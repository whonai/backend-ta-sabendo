import { Router } from 'express';
import EventModel from '../models/event';
import EventParticipationModel from '../models/eventParticipation';
import UserModel from '../models/user';
import type { ParticipationKind } from '../models/eventParticipation';
import { formatYmdInBahia } from '../utils/eventSchedule';

const router = Router();

const DEFAULT_PAGE = 1;
const DEFAULT_ENGAGEMENT_LIMIT = 25;
const DEFAULT_DETAIL_USER_LIMIT = 50;
const MAX_LIMIT = 100;

type EngagementPeriod = 'upcoming' | 'all' | 'past';

function parsePageLimit(
  query: Record<string, string | undefined>,
  defaultLimit: number
): { page: number; limit: number; skip: number } {
  const pageRaw = Number.parseInt(String(query.page ?? DEFAULT_PAGE), 10);
  const limitRaw = Number.parseInt(String(query.limit ?? defaultLimit), 10);
  const page = Number.isFinite(pageRaw) ? Math.max(1, pageRaw) : DEFAULT_PAGE;
  const limit = Number.isFinite(limitRaw)
    ? Math.min(MAX_LIMIT, Math.max(1, limitRaw))
    : defaultLimit;
  return { page, limit, skip: (page - 1) * limit };
}

function parseEngagementPeriod(raw: string | undefined): EngagementPeriod {
  if (raw === 'past' || raw === 'all') return raw;
  return 'upcoming';
}

function escapeRegexLiteral(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildEngagementListFilter(period: EngagementPeriod, searchQuery: string): Record<string, unknown> {
  const todayYmd = formatYmdInBahia();
  const clauses: Record<string, unknown>[] = [
    { $or: [{ goingCount: { $gt: 0 } }, { interestedCount: { $gt: 0 } }] },
  ];

  if (period === 'upcoming') {
    clauses.push({ date: { $gte: todayYmd } });
  } else if (period === 'past') {
    clauses.push({ date: { $lt: todayYmd, $type: 'string' } });
  }

  const trimmed = searchQuery.trim();
  if (trimmed) {
    const re = new RegExp(escapeRegexLiteral(trimmed), 'i');
    clauses.push({
      $or: [{ title: re }, { venueName: re }, { address: re }, { neighborhood: re }],
    });
  }

  return { $and: clauses };
}

const ENGAGEMENT_EVENT_SELECT = [
  'id',
  'title',
  'date',
  'startTime',
  'venueName',
  'address',
  'neighborhood',
  'category',
  'goingCount',
  'interestedCount',
].join(' ');

function mapEngagementEventRow(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    title: String(row.title ?? ''),
    date: String(row.date ?? ''),
    startTime: String(row.startTime ?? ''),
    venueName: String(row.venueName ?? ''),
    address: String(row.address ?? ''),
    neighborhood: String(row.neighborhood ?? ''),
    category: String(row.category ?? ''),
    goingCount: Number(row.goingCount ?? 0),
    interestedCount: Number(row.interestedCount ?? 0),
  };
}

async function summarizeGlobalEngagement(): Promise<{
  totalGoing: number;
  totalInterested: number;
  conversionRatePercent: number | null;
}> {
  const [agg] = await EventModel.aggregate<{
    totalGoing: number;
    totalInterested: number;
  }>([
    {
      $group: {
        _id: null,
        totalGoing: { $sum: { $ifNull: ['$goingCount', 0] } },
        totalInterested: { $sum: { $ifNull: ['$interestedCount', 0] } },
      },
    },
  ]);

  const totalGoing = Number(agg?.totalGoing ?? 0);
  const totalInterested = Number(agg?.totalInterested ?? 0);
  const conversionRatePercent =
    totalInterested > 0 ? Math.round((totalGoing / totalInterested) * 1000) / 10 : null;

  return { totalGoing, totalInterested, conversionRatePercent };
}

type EngagementUserRow = {
  userId: string;
  recordedAt: string | null;
  user: {
    id: string;
    name: string | null;
    email: string | null;
    avatar: string | null;
  };
};

async function listParticipationUsers(
  eventId: string,
  kind: ParticipationKind,
  limit: number
): Promise<{ total: number; users: EngagementUserRow[] }> {
  const filter = { eventId, kind };
  const [total, participationRows] = await Promise.all([
    EventParticipationModel.countDocuments(filter),
    EventParticipationModel.find(filter)
      .select('userId createdAt')
      .sort({ createdAt: -1 })
      .limit(limit)
      .lean(),
  ]);

  const userIds = [
    ...new Set(participationRows.map((row) => String((row as { userId: string }).userId))),
  ];
  const userRows =
    userIds.length === 0
      ? []
      : await UserModel.find({ id: { $in: userIds } })
          .select('id name email avatarUrl')
          .lean();

  const userById = new Map(
    userRows.map((row) => {
      const r = row as Record<string, unknown>;
      return [
        String(r.id),
        {
          id: String(r.id),
          name: String(r.name ?? '').trim() || null,
          email: String(r.email ?? '').trim() || null,
          avatar: String(r.avatarUrl ?? '').trim() || null,
        },
      ];
    })
  );

  const users = participationRows.map((row) => {
    const r = row as { userId: string; createdAt?: string };
    return {
      userId: String(r.userId),
      recordedAt: r.createdAt ?? null,
      user: userById.get(String(r.userId)) ?? {
        id: String(r.userId),
        name: null,
        email: null,
        avatar: null,
      },
    };
  });

  return { total, users };
}

/** KPIs globais + lista paginada por engajamento (Tô dentro / interesse). */
router.get('/events/engagement', async (req, res) => {
  const query = req.query as Record<string, string | undefined>;
  const period = parseEngagementPeriod(query.period);
  const search = String(query.q ?? '');
  const { page, limit, skip } = parsePageLimit(query, DEFAULT_ENGAGEMENT_LIMIT);
  const filter = buildEngagementListFilter(period, search);

  const [summary, total, rows] = await Promise.all([
    summarizeGlobalEngagement(),
    EventModel.countDocuments(filter),
    EventModel.find(filter)
      .select(ENGAGEMENT_EVENT_SELECT)
      .sort({ goingCount: -1, interestedCount: -1, date: -1, id: 1 })
      .skip(skip)
      .limit(limit)
      .lean(),
  ]);

  const totalPages = Math.max(1, Math.ceil(total / limit));
  res.json({
    summary,
    events: rows.map((row) => mapEngagementEventRow(row as Record<string, unknown>)),
    period,
    q: search.trim(),
    page,
    limit,
    total,
    totalPages,
  });
});

router.get('/events/:eventId/engagement-detail', async (req, res) => {
  const eventId = req.params.eventId;
  const query = req.query as Record<string, string | undefined>;
  const limitRaw = Number.parseInt(String(query.limit ?? DEFAULT_DETAIL_USER_LIMIT), 10);
  const limit = Number.isFinite(limitRaw)
    ? Math.min(MAX_LIMIT, Math.max(1, limitRaw))
    : DEFAULT_DETAIL_USER_LIMIT;

  const eventRow = await EventModel.findOne({ id: eventId })
    .select(ENGAGEMENT_EVENT_SELECT)
    .lean();
  if (!eventRow) {
    return res.status(404).json({ message: 'Evento não encontrado' });
  }

  const [going, interested] = await Promise.all([
    listParticipationUsers(eventId, 'going', limit),
    listParticipationUsers(eventId, 'interested', limit),
  ]);

  res.json({
    event: mapEngagementEventRow(eventRow as Record<string, unknown>),
    going: {
      total: going.total,
      users: going.users,
    },
    interested: {
      total: interested.total,
      users: interested.users,
    },
    userListLimit: limit,
  });
});

export default router;