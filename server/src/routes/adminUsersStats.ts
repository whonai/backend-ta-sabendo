import { Router } from 'express';
import UserModel from '../models/user';
import { ADMIN_ACTIVE_USERS_FILTER } from '../services/users/adminActiveUsersFilter';

const router = Router();

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
const DEFAULT_PAGE = 1;
const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 100;

export type AdminUsersStatsResponse = {
  total: number;
  newLast7Days: number;
  users: { id: string; displayName: string }[];
  page: number;
  limit: number;
  totalPages: number;
};

function displayNameFromUser(row: Record<string, unknown>): string {
  const name = String(row.name ?? '').trim();
  if (name) return name;
  const email = String(row.email ?? '').trim();
  if (email.includes('@')) return email.split('@')[0] ?? email;
  return email || 'Usuário sem nome';
}

function parsePageLimit(query: Record<string, string | undefined>): {
  page: number;
  limit: number;
  skip: number;
} {
  const pageRaw = Number.parseInt(String(query.page ?? DEFAULT_PAGE), 10);
  const limitRaw = Number.parseInt(String(query.limit ?? DEFAULT_LIMIT), 10);
  const page = Number.isFinite(pageRaw) ? Math.max(1, pageRaw) : DEFAULT_PAGE;
  const limit = Number.isFinite(limitRaw)
    ? Math.min(MAX_LIMIT, Math.max(1, limitRaw))
    : DEFAULT_LIMIT;
  return { page, limit, skip: (page - 1) * limit };
}

router.get('/users/stats', async (req, res) => {
  const query = req.query as Record<string, string | undefined>;
  const { page, limit, skip } = parsePageLimit(query);
  const since = new Date(Date.now() - SEVEN_DAYS_MS);

  const activeFilter = ADMIN_ACTIVE_USERS_FILTER;

  const [total, newLast7Days, rows] = await Promise.all([
    UserModel.countDocuments(activeFilter),
    UserModel.countDocuments({ ...activeFilter, createdAt: { $gte: since } }),
    UserModel.find(activeFilter)
      .select('id email name createdAt isActive')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
  ]);

  const users = rows
    .map((raw) => {
      const row = raw as Record<string, unknown>;
      const id = String(row.id ?? '').trim();
      if (!id) return null;
      return { id, displayName: displayNameFromUser(row) };
    })
    .filter((row): row is { id: string; displayName: string } => row != null);

  const totalPages = Math.max(1, Math.ceil(total / limit));

  res.json({
    total,
    newLast7Days,
    users,
    page,
    limit,
    totalPages,
  } satisfies AdminUsersStatsResponse);
});

export default router;