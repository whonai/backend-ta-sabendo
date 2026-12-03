import { Router } from 'express';
import { bearerUserId } from '../auth/bearer';
import {
  getVapidPublicKey,
  isWebPushConfigured,
  removePushSubscription,
  upsertPushSubscription,
} from '../services/push/webPushService';

const router = Router();

router.get('/vapid-public-key', (_req, res) => {
  const publicKey = getVapidPublicKey();
  if (!publicKey || !isWebPushConfigured()) {
    return res.status(503).json({ message: 'Notificações push não configuradas no servidor.' });
  }
  res.json({ publicKey, enabled: true });
});

router.post('/subscribe', async (req, res) => {
  const endpoint = typeof req.body?.endpoint === 'string' ? req.body.endpoint.trim() : '';
  const p256dh = typeof req.body?.keys?.p256dh === 'string' ? req.body.keys.p256dh.trim() : '';
  const auth = typeof req.body?.keys?.auth === 'string' ? req.body.keys.auth.trim() : '';
  if (!endpoint || !p256dh || !auth) {
    return res.status(400).json({ message: 'Subscription Web Push inválida (endpoint, p256dh, auth).' });
  }
  if (!isWebPushConfigured()) {
    return res.status(503).json({ message: 'Notificações push não configuradas no servidor.' });
  }

  const userId = bearerUserId(req) || undefined;
  try {
    await upsertPushSubscription({ endpoint, keys: { p256dh, auth } }, userId);
    res.status(201).json({ success: true });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    res.status(500).json({ message: 'Falha ao salvar subscription', error: message });
  }
});

router.post('/unsubscribe', async (req, res) => {
  const endpoint = typeof req.body?.endpoint === 'string' ? req.body.endpoint.trim() : '';
  if (!endpoint) {
    return res.status(400).json({ message: 'endpoint obrigatório' });
  }
  await removePushSubscription(endpoint);
  res.json({ success: true });
});

export default router;