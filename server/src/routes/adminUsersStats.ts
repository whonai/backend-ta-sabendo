import { Router } from 'express';
import UserModel from '../models/user';

const router = Router();

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

export type AdminUsersStatsResponse = {
  total: number;
  newLast7Days: number;
  users: { id: string; displayName: string }[];
};

function displayNameFromUser(row: Record<string, unknown>): string {
  const name = String(row.name ?? '').trim();
  if (name) return name;
  const email = String(row.email ?? '').trim();
  if (email.includes('@')) return email.split('@')[0] ?? email;
  return email || 'Usuário sem nome';
}

router.get('/users/stats', async (_req, res) => {
  const since = new Date(Date.now() - SEVEN_DAYS_MS);
  const rows = await UserModel.find({})
    .select('id email name createdAt')
    .sort({ createdAt: -1 })
    .lean();

  const seenIds = new Set<string>();
  const seenEmails = new Set<string>();
  const users: AdminUsersStatsResponse['users'] = [];
  let newLast7Days = 0;

  for (const raw of rows) {
    const row = raw as Record<string, unknown>;
    const id = String(row.id ?? '').trim();
    if (!id || seenIds.has(id)) continue;

    const emailNorm = String(row.email ?? '')
      .trim()
      .toLowerCase();
    if (emailNorm && seenEmails.has(emailNorm)) continue;

    seenIds.add(id);
    if (emailNorm) seenEmails.add(emailNorm);
    users.push({ id, displayName: displayNameFromUser(row) });

    const created =
      row.createdAt instanceof Date ? row.createdAt : new Date(String(row.createdAt ?? ''));
    if (!Number.isNaN(created.getTime()) && created >= since) newLast7Days += 1;
  }

  const total = users.length;

  res.json({ total, newLast7Days, users } satisfies AdminUsersStatsResponse);
});

export default router;