import { Router } from 'express';
import EventModel from '../models/event';
import { reprocessSymplaPendingLocation } from '../services/events/reprocessSymplaPendingLocation';
import { reprocessInvalidEventGeo } from '../services/events/reprocessInvalidEventGeo';
import { migrateEventNormalization } from '../services/events/migrateEventNormalization';
import {
  buildPublicEventsMotorByCityMatch,
  canonicalMotorCityGroupKey,
} from '../services/events/publicEventsListFilter';
import {
  resolveMunicipalityByCitySlug,
  resolveMunicipalityById,
} from '../services/geo/municipalityResolver';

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
  /** Mesmo critério de GET /events (status público + horizonte de datas). */
  const rows = await EventModel.aggregate<{
    _id: string;
    published: number;
    municipalityName?: string;
    municipalityUf?: string;
  }>([
    { $match: buildPublicEventsMotorByCityMatch() },
    {
      $addFields: {
        groupCityKey: {
          $let: {
            vars: { slug: { $ifNull: ['$citySlug', ''] } },
            in: {
              $cond: [
                { $gt: [{ $strLenCP: '$$slug' }, 0] },
                '$$slug',
                { $ifNull: ['$municipalityIbgeId', 'sem-cidade'] },
              ],
            },
          },
        },
      },
    },
    {
      $group: {
        _id: '$groupCityKey',
        published: { $sum: 1 },
        municipalityName: { $first: '$municipalityName' },
        municipalityUf: { $first: '$municipalityUf' },
      },
    },
    { $sort: { published: -1, _id: 1 } },
  ]);

  const merged = new Map<
    string,
    { published: number; municipalityName: string; municipalityUf: string }
  >();

  for (const row of rows) {
    const key = canonicalMotorCityGroupKey(
      row._id,
      row.municipalityName,
      row.municipalityUf
    );
    const prev = merged.get(key);
    const name = String(row.municipalityName || '').trim();
    const uf = String(row.municipalityUf || '').trim();
    const labelFields =
      resolveMunicipalityByCitySlug(key) ?? resolveMunicipalityById(row._id);
    const municipalityName =
      labelFields?.municipalityName ||
      name ||
      key.replace(/-/g, ' ');
    const municipalityUf = labelFields?.municipalityUf || uf;

    if (prev) {
      prev.published += row.published;
      if (!prev.municipalityName && municipalityName) prev.municipalityName = municipalityName;
      if (!prev.municipalityUf && municipalityUf) prev.municipalityUf = municipalityUf;
    } else {
      merged.set(key, {
        published: row.published,
        municipalityName,
        municipalityUf,
      });
    }
  }

  const cities: AdminEventsByCityRow[] = [...merged.entries()]
    .map(([citySlug, meta]) => ({
      citySlug,
      municipalityName: meta.municipalityName,
      municipalityUf: meta.municipalityUf,
      published: meta.published,
    }))
    .sort((a, b) => b.published - a.published || a.citySlug.localeCompare(b.citySlug));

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

router.post('/events/reprocess-invalid-geo', async (req, res) => {
  try {
    const limit = req.body?.limit != null ? Number(req.body.limit) : undefined;
    const dryRun = req.body?.dryRun === true;
    const includePendingReview = req.body?.includePendingReview !== false;
    const citySlug =
      typeof req.body?.citySlug === 'string' && req.body.citySlug.trim()
        ? req.body.citySlug.trim()
        : 'feira-de-santana-ba';
    const excludeSources = Array.isArray(req.body?.excludeSources)
      ? (req.body.excludeSources as string[])
      : req.body?.includeSympla === true
        ? []
        : ['sympla'];
    const result = await reprocessInvalidEventGeo({
      limit,
      dryRun,
      includePendingReview,
      citySlug,
      excludeSources,
    });
    res.json({ ok: true, ...result });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Falha ao re-geocodificar pins inválidos';
    res.status(500).json({ ok: false, message });
  }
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