import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import InstagramRadarProfileModel from '../models/instagramRadarProfile';
import { normalizeInstagramRadarHandle } from '../services/instagram/normalizeInstagramRadarHandle';

const router = Router();

export type InstagramRadarProfileDto = {
  id: string;
  handle: string;
  active: boolean;
  consecutiveEmptyRuns: number;
  lastScrapedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

function toDto(row: Record<string, unknown>): InstagramRadarProfileDto {
  const lastScrapedAt = row.lastScrapedAt;
  const createdAt = row.createdAt;
  const updatedAt = row.updatedAt;
  return {
    id: String(row.id),
    handle: String(row.handle),
    active: Boolean(row.active ?? true),
    consecutiveEmptyRuns: Number(row.consecutiveEmptyRuns ?? 0),
    lastScrapedAt:
      lastScrapedAt instanceof Date
        ? lastScrapedAt.toISOString()
        : lastScrapedAt
          ? String(lastScrapedAt)
          : null,
    createdAt:
      createdAt instanceof Date ? createdAt.toISOString() : String(createdAt ?? new Date().toISOString()),
    updatedAt:
      updatedAt instanceof Date ? updatedAt.toISOString() : String(updatedAt ?? new Date().toISOString()),
  };
}

router.get('/instagram-radar', async (_req, res) => {
  const rows = await InstagramRadarProfileModel.find().sort({ createdAt: -1 }).lean();
  res.json({
    items: rows.map((r) => toDto(r as Record<string, unknown>)),
  });
});

router.post('/instagram-radar', async (req, res) => {
  const inputRaw = String(req.body?.handle ?? req.body?.username ?? req.body?.profile ?? '').trim();
  const normalized = normalizeInstagramRadarHandle(inputRaw);
  if (!normalized.ok) {
    res.status(400).json({ message: normalized.message, code: normalized.code });
    return;
  }

  const existing = await InstagramRadarProfileModel.findOne({ handle: normalized.handle }).lean();
  if (existing) {
    res.status(409).json({
      message: `@${normalized.handle} já está cadastrado no Radar IG.`,
      code: 'duplicate_handle',
      profile: toDto(existing as Record<string, unknown>),
    });
    return;
  }

  const now = new Date();
  const doc = {
    id: uuidv4(),
    handle: normalized.handle,
    active: true,
    consecutiveEmptyRuns: 0,
    lastScrapedAt: null,
    createdAt: now,
    updatedAt: now,
  };

  await InstagramRadarProfileModel.create(doc);
  res.status(201).json({ profile: toDto(doc as unknown as Record<string, unknown>) });
});

router.patch('/instagram-radar/:id', async (req, res) => {
  const row = await InstagramRadarProfileModel.findOne({ id: req.params.id }).lean();
  if (!row) {
    res.status(404).json({ message: 'Perfil não encontrado.' });
    return;
  }

  const activeRaw = req.body?.active;
  const nextActive =
    typeof activeRaw === 'boolean' ? activeRaw : !(row as Record<string, unknown>).active;

  const now = new Date();
  const update: Record<string, unknown> = { active: nextActive, updatedAt: now };
  if (nextActive) {
    update.consecutiveEmptyRuns = 0;
  }

  await InstagramRadarProfileModel.updateOne({ id: req.params.id }, update);
  const updated = await InstagramRadarProfileModel.findOne({ id: req.params.id }).lean();
  res.json({ profile: toDto(updated as Record<string, unknown>) });
});

router.delete('/instagram-radar/:id', async (req, res) => {
  const deleted = await InstagramRadarProfileModel.findOneAndDelete({ id: req.params.id }).lean();
  if (!deleted) {
    res.status(404).json({ message: 'Perfil não encontrado.' });
    return;
  }
  res.json({ ok: true, profile: toDto(deleted as Record<string, unknown>) });
});

export default router;