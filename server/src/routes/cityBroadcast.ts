import { Router } from 'express';
import { getActiveCityBroadcastBanner } from '../services/cityBroadcastService';

const router = Router();

/** Faixa global ativa (público, sem auth). */
router.get('/', async (_req, res) => {
  const banner = await getActiveCityBroadcastBanner();
  res.json({ banner });
});

export default router;