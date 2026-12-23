import { Router } from 'express';
import { requireAdmin } from '../middleware/requireAdmin';

const router = Router();

router.get('/', requireAdmin, (req, res) => {
  res.json({
    headers: req.headers,
    query: req.query,
    path: req.path,
    time: new Date().toISOString(),
  });
});

export default router;
