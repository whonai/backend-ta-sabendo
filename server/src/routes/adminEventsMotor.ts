import { Router } from 'express';
import EventModel from '../models/event';
import { reprocessSymplaPendingLocation } from '../services/events/reprocessSymplaPendingLocation';

const router = Router();

const MOTOR_STATUS_KEYS = ['published', 'pending_location', 'pending', 'filtered_out'] as const;

export type AdminEventsMotorStatsResponse = {
  counts: Record<(typeof MOTOR_STATUS_KEYS)[number], number>;
  total: number;
};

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