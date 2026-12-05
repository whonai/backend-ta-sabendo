import { Router } from 'express';
import EventModel from '../models/event';
import { reprocessSymplaPendingLocation } from '../services/events/reprocessSymplaPendingLocation';
import { migrateEventNormalization } from '../services/events/migrateEventNormalization';

const router = Router();

const MOTOR_STATUS_KEYS = ['published', 'pending_location', 'pending', 'filtered_out'] as const;

export type AdminEventsMotorStatsResponse = {
  counts: Record<(typeof MOTOR_STATUS_KEYS)[number], number>;
  total: number;
};

export type AdminEventsByCityRow = {
  citySlug: string;
  municipalityName: string;
  municipalityUf: string;
  published: number;
};

router.get('/events/by-city', async (_req, res) => {
  const rows = await EventModel.aggregate<{
    _id: string;
    published: number;
    municipalityName?: string;
    municipalityUf?: string;
  }>([
    { $match: { status: 'published' } },
    {
      $group: {
        _id: { $ifNull: ['$citySlug', 'sem-cidade'] },
        published: { $sum: 1 },
        municipalityName: { $first: '$municipalityName' },
        municipalityUf: { $first: '$municipalityUf' },
      },
    },
    { $sort: { published: -1, _id: 1 } },
  ]);

  const cities: AdminEventsByCityRow[] = rows.map((row) => ({
    citySlug: row._id,
    municipalityName: String(row.municipalityName || '').trim() || row._id.replace(/-/g, ' '),
    municipalityUf: String(row.municipalityUf || '').trim(),
    published: row.published,
  }));

  res.json({ cities, totalPublished: cities.reduce((sum, c) => sum + c.published, 0) });
});

router.post('/events/migrate-normalize', async (req, res) => {
  try {
    const limit = Number(req.body?.limit) || 20_000;
    const result = await migrateEventNormalization(limit);
    res.json({ ok: true, ...result });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Falha na migração';
    res.status(500).json({ ok: false, message });
  }
});

router.get('/events/stats', async (_req, res) => {
  const entries = await Promise.all(
    MOTOR_STATUS_KEYS.map(async (status) => [status, await EventModel.countDocuments({ status })] as const)
  );
  const counts = Object.fromEntries(entries) as AdminEventsMotorStatsResponse['counts'];
  const total = entries.reduce((sum, [, n]) => sum + n, 0);
  res.json({ counts, total } satisfies AdminEventsMotorStatsResponse);
});

router.post('/events/reprocess-pending-location', async (_req, res) => {
  try {
    const result = await reprocessSymplaPendingLocation();
    const entries = await Promise.all(
      MOTOR_STATUS_KEYS.map(async (status) => [status, await EventModel.countDocuments({ status })] as const)
    );
    const counts = Object.fromEntries(entries) as AdminEventsMotorStatsResponse['counts'];
    res.json({
      ok: true,
      ...result,
      counts,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Falha ao reprocessar';
    res.status(500).json({ ok: false, message });
  }
});

export default router;