import { Router } from 'express';
import mongoose from 'mongoose';
import {
  buildEventTitleSearchFilter,
  mapMongoEventToDiagnosticRow,
  type EventDiagnosticRow,
} from '../services/events/eventDiagnosticSearch';

const router = Router();

const MAX_LIMIT = 50;
const DEFAULT_LIMIT = 20;

router.get('/events/diagnostics/search', async (req, res) => {
  try {
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    const limitRaw = Number.parseInt(String(req.query.limit ?? DEFAULT_LIMIT), 10);
    const limit = Number.isFinite(limitRaw)
      ? Math.min(MAX_LIMIT, Math.max(1, limitRaw))
      : DEFAULT_LIMIT;

    const filter = buildEventTitleSearchFilter(q);
    const db = mongoose.connection.db;
    if (!db) {
      return res.status(503).json({ message: 'MongoDB não conectado' });
    }

    const rows = await db
      .collection('events')
      .find(filter)
      .project({
        _id: 1,
        id: 1,
        title: 1,
        status: 1,
        city: 1,
        citySlug: 1,
        municipalityName: 1,
        date: 1,
        startDate: 1,
        startTime: 1,
        updatedAt: 1,
        source: 1,
        venueName: 1,
      })
      .sort({ updatedAt: -1 })
      .limit(limit)
      .toArray();

    const items: EventDiagnosticRow[] = rows.map((row) =>
      mapMongoEventToDiagnosticRow(row as Record<string, unknown>)
    );

    res.json({ query: q.trim(), count: items.length, items });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Falha na busca diagnóstica';
    const status = message.includes('2 caracteres') ? 400 : 500;
    res.status(status).json({ message });
  }
});

export default router;