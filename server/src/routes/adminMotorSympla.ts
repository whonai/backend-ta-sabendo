import { Router } from 'express';
import { runSymplaMotorCollect } from '../services/motor/runSymplaMotorCollect';

const DEFAULT_CITY_SLUG = 'feira-de-santana-ba';

const router = Router();

const CITY_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function parseCitySlug(raw: unknown): string {
  if (typeof raw === 'string' && raw.trim()) {
    const slug = raw.trim().toLowerCase();
    if (!CITY_SLUG_PATTERN.test(slug)) {
      throw new Error('citySlug inválido — use o formato sympla, ex.: feira-de-santana-ba');
    }
    return slug;
  }
  const fromEnv = process.env.SYMPLA_CITY?.trim() || process.env.SYMPPLA_CITY_SLUG?.trim();
  return fromEnv || DEFAULT_CITY_SLUG;
}

function parseMaxEvents(raw: unknown): number | undefined {
  const fromEnv = process.env.SYMPPLA_MAX_EVENTS?.trim();
  const n = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw) : fromEnv ? Number(fromEnv) : NaN;
  if (Number.isFinite(n) && n > 0) return Math.min(500, Math.floor(n));
  return undefined;
}

router.post('/motor/sympla/collect', async (req, res) => {
  try {
    const citySlug = parseCitySlug(req.body?.citySlug);
    const maxEventPages = parseMaxEvents(req.body?.maxEvents);
    const result = await runSymplaMotorCollect({ citySlug, maxEventPages });

    res.json({
      ok: true,
      ...result,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Falha na coleta Sympla';
    res.status(500).json({ ok: false, message });
  }
});

router.get('/motor/sympla/recent', async (req, res) => {
  const limitRaw = Number(req.query.limit);
  const limit = Number.isFinite(limitRaw) ? Math.min(100, Math.max(1, Math.floor(limitRaw))) : 20;
  const MotorSymplaEventModel = (await import('../models/motorSymplaEvent')).default;
  const rows = await MotorSymplaEventModel.find({ source: 'sympla' })
    .sort({ scraped_at: -1 })
    .limit(limit)
    .lean();
  res.json({ items: rows, count: rows.length });
});

export default router;