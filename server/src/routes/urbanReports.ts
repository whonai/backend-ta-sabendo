import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import UrbanReportModel from '../models/urbanReport';
import { ReputationLevel, UrbanReport } from '../types';
import { toUrbanReport } from '../mappers';
import { getRequestUserId, requireAuth } from '../middleware/requireAuth';

const router = Router();

const DEFAULT_CREATOR = {
  id: 'usr_community',
  name: 'Comunidade',
  reputationLevel: 'Colaborador' as ReputationLevel,
};

function sanitizeQueryString(raw: unknown, maxLen = 80): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > maxLen) return null;
  return trimmed;
}

async function findReportMapped(id: string): Promise<UrbanReport | null> {
  const safeId = sanitizeQueryString(id, 100);
  if (!safeId) return null;
  const raw = await UrbanReportModel.findOne({ id: safeId }).lean();
  if (!raw) return null;
  return toUrbanReport(raw as Record<string, unknown>);
}

async function saveReport(report: UrbanReport): Promise<UrbanReport> {
  await UrbanReportModel.findOneAndUpdate({ id: report.id }, report, { upsert: true, new: true });
  return report;
}

router.get('/', async (req, res) => {
  try {
    const safeType = sanitizeQueryString(req.query.type, 50);
    const safeNeighborhood = sanitizeQueryString(req.query.neighborhood, 100);

    if (req.query.type !== undefined && !safeType) {
      return res.status(400).json({ message: 'Filtro type inválido' });
    }
    if (req.query.neighborhood !== undefined && !safeNeighborhood) {
      return res.status(400).json({ message: 'Filtro neighborhood inválido' });
    }

    const filter: Record<string, string> = {};
    if (safeType) filter.type = safeType;
    if (safeNeighborhood) filter.neighborhood = safeNeighborhood;

    const rows = await UrbanReportModel.find(filter)
      .sort({ createdAt: -1 })
      .limit(200)
      .lean();
    res.json(rows.map((r) => toUrbanReport(r as Record<string, unknown>)));
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Erro ao listar relatos';
    res.status(500).json({ message });
  }
});

router.post('/', requireAuth, async (req, res) => {
  const userId = getRequestUserId(req)!;
  const body = req.body as Partial<UrbanReport>;
  const now = new Date().toISOString();
  const title =
    typeof body.title === 'string' && body.title.trim()
      ? body.title.trim().slice(0, 140)
      : typeof body.description === 'string' && body.description.trim()
        ? body.description.trim().slice(0, 140)
        : 'Relato urbano';

  const newReport: UrbanReport = {
    id: uuidv4(),
    type: (sanitizeQueryString(body.type, 50) || 'other') as UrbanReport['type'],
    title,
    description:
      typeof body.description === 'string' ? body.description.trim().slice(0, 600) : undefined,
    streetName: typeof body.streetName === 'string' ? body.streetName.trim().slice(0, 140) : '',
    neighborhood: sanitizeQueryString(body.neighborhood, 100) || 'Centro',
    coordinates: body.coordinates || { lat: -12.2575, lng: -38.9668 },
    status: 'unconfirmed',
    confirmationsCount: 1,
    disputesCount: 0,
    reliabilityScore: 60,
    imageUrl: typeof body.imageUrl === 'string' ? body.imageUrl.trim() : undefined,
    createdBy: {
      ...DEFAULT_CREATOR,
      id: userId,
    },
    createdAt: now,
    lastConfirmedAt: now,
  };

  try {
    await saveReport(newReport);
    res.status(201).json(newReport);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Erro desconhecido';
    res.status(500).json({ message: 'Erro criando relato', error: message });
  }
});

router.post('/:id/confirm', requireAuth, async (req, res) => {
  const rep = await findReportMapped(req.params.id);
  if (!rep) return res.status(404).json({ message: 'Relato não encontrado' });

  const now = new Date().toISOString();
  rep.confirmationsCount += 1;
  rep.hasUserConfirmed = true;
  rep.reliabilityScore = Math.min(99, rep.reliabilityScore + 10);
  if (rep.status === 'unconfirmed') rep.status = 'confirmed';
  if (rep.confirmationsCount >= 15) rep.status = 'high_confidence';
  rep.lastConfirmedAt = now;

  await saveReport(rep);
  res.json(rep);
});

router.post('/:id/dispute', requireAuth, async (req, res) => {
  const rep = await findReportMapped(req.params.id);
  if (!rep) return res.status(404).json({ message: 'Relato não encontrado' });

  rep.disputesCount += 1;
  rep.reliabilityScore = Math.max(0, rep.reliabilityScore - 10);
  if (rep.disputesCount >= 3) rep.status = 'disputed';

  await saveReport(rep);
  res.json(rep);
});

export default router;

