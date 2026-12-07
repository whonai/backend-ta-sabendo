import { Router } from 'express';
import EventModel from '../models/event';
import EventParticipationModel from '../models/eventParticipation';
import UserModel from '../models/user';

const router = Router();

const DEFAULT_PAGE = 1;
const DEFAULT_ATTENDANCE_LIMIT = 20;
const DEFAULT_PARTICIPANTS_LIMIT = 30;
const MAX_LIMIT = 100;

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

const CONFIRMED_ATTENDANCE_EVENT_SELECT = [
  'id',
  'title',
  'date',
  'startTime',
  'venueName',
  'goingCount',
  'confirmationsCount',
].join(' ');

/** Eventos com pelo menos uma presença “Tô dentro” (goingCount desnormalizado). */
router.get('/events/confirmed-attendance', async (req, res) => {
  const query = req.query as Record<string, string | undefined>;
  const { page, limit, skip } = parsePageLimit(query, DEFAULT_ATTENDANCE_LIMIT);
  const filter = { goingCount: { $gt: 0 } };

  const [total, rows] = await Promise.all([
    EventModel.countDocuments(filter),
    EventModel.find(filter)
      .select(CONFIRMED_ATTENDANCE_EVENT_SELECT)
      .sort({ goingCount: -1, date: -1, id: 1 })
      .skip(skip)
      .limit(limit)
      .lean(),
  ]);

  const totalPages = Math.max(1, Math.ceil(total / limit));
  res.json({
    events: rows.map((row) => {
      const r = row as Record<string, unknown>;
      return {
        id: String(r.id),
        title: String(r.title ?? ''),
        date: String(r.date ?? ''),
        startTime: String(r.startTime ?? ''),
        venueName: String(r.venueName ?? ''),
        goingCount: Number(r.goingCount ?? 0),
        confirmationsCount: Number(r.confirmationsCount ?? 0),
      };
    }),
    page,
    limit,
    total,
    totalPages,
  });
});

router.get('/events/:eventId/participants', async (req, res) => {
  const eventId = req.params.eventId;
  const query = req.query as Record<string, string | undefined>;
  const { page, limit, skip } = parsePageLimit(query, DEFAULT_PARTICIPANTS_LIMIT);

  const eventExists = await EventModel.findOne({ id: eventId }).select('id title goingCount').lean();
  if (!eventExists) {
    return res.status(404).json({ message: 'Evento não encontrado' });
  }

  const participationFilter = { eventId, kind: 'going' };
  const [total, participationRows] = await Promise.all([
    EventParticipationModel.countDocuments(participationFilter),
    EventParticipationModel.find(participationFilter)
      .select('userId createdAt')
      .sort({ createdAt: -1 })
      .skip(skip)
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

  const participants = participationRows.map((row) => {
    const r = row as { userId: string; createdAt?: string };
    return {
      userId: String(r.userId),
      confirmedAt: r.createdAt ?? null,
      user: userById.get(String(r.userId)) ?? {
        id: String(r.userId),
        name: null,
        email: null,
        avatar: null,
      },
    };
  });

  const totalPages = Math.max(1, Math.ceil(total / limit));
  res.json({
    eventId,
    goingCount: Number((eventExists as { goingCount?: number }).goingCount ?? total),
    participants,
    page,
    limit,
    total,
    totalPages,
  });
});

export default router;