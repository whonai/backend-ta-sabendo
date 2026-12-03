import { v4 as uuidv4 } from 'uuid';
import webpush from 'web-push';
import PushSubscriptionModel from '../../models/pushSubscription';
import type { AppEvent } from '../../types';

let configured = false;

export function configureWebPush(): void {
  const publicKey = process.env.VAPID_PUBLIC_KEY?.trim();
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
  const subject = process.env.VAPID_SUBJECT?.trim() || 'mailto:support@tarolando.app';
  if (!publicKey || !privateKey) {
    configured = false;
    return;
  }
  webpush.setVapidDetails(subject, publicKey, privateKey);
  configured = true;
}

export function getVapidPublicKey(): string | null {
  return process.env.VAPID_PUBLIC_KEY?.trim() || null;
}

export function isWebPushConfigured(): boolean {
  return configured;
}

export type PushSubscriptionInput = {
  endpoint: string;
  keys: { p256dh: string; auth: string };
};

export async function upsertPushSubscription(
  input: PushSubscriptionInput,
  userId?: string
): Promise<void> {
  const now = new Date().toISOString();
  await PushSubscriptionModel.findOneAndUpdate(
    { endpoint: input.endpoint },
    {
      $set: {
        endpoint: input.endpoint,
        keys: input.keys,
        userId: userId || undefined,
        updatedAt: now,
      },
      $setOnInsert: { id: uuidv4(), createdAt: now },
    },
    { upsert: true, new: true }
  );
}

export async function removePushSubscription(endpoint: string): Promise<void> {
  await PushSubscriptionModel.deleteOne({ endpoint });
}

function frontendBaseUrl(): string {
  const fromEnv = process.env.FRONTEND_URL?.trim();
  if (fromEnv) return fromEnv.replace(/\/$/, '');
  const cors = process.env.CORS_ORIGINS?.split(',')[0]?.trim();
  return cors ? cors.replace(/\/$/, '') : '';
}

export type EventPushDispatchResult = {
  configured: boolean;
  subscriptionCount: number;
  sent: number;
  staleSubscriptionsRemoved: number;
};

export async function notifyNewPublishedEvent(ev: AppEvent): Promise<EventPushDispatchResult> {
  const empty: EventPushDispatchResult = {
    configured: false,
    subscriptionCount: 0,
    sent: 0,
    staleSubscriptionsRemoved: 0,
  };
  if (!configured) return empty;

  const subs = await PushSubscriptionModel.find().lean();
  if (!subs.length) {
    return { configured: true, subscriptionCount: 0, sent: 0, staleSubscriptionsRemoved: 0 };
  }

  const base = frontendBaseUrl();
  const eventPath = `/?event=${encodeURIComponent(ev.id)}`;
  const eventUrl = base ? `${base}${eventPath}` : eventPath;

  const venue = ev.venueName?.trim() || ev.neighborhood?.trim() || 'Feira de Santana';
  const payload = JSON.stringify({
    title: 'Novo evento na cidade',
    body: `${ev.title} · ${venue}`,
    icon: '/pwa-192x192.png',
    tag: `event-${ev.id}`,
    data: { url: eventUrl, eventId: ev.id },
  });

  let sent = 0;
  let staleSubscriptionsRemoved = 0;

  await Promise.allSettled(
    subs.map(async (sub) => {
      const subscription = {
        endpoint: sub.endpoint,
        keys: sub.keys as { p256dh: string; auth: string },
      };
      try {
        await webpush.sendNotification(subscription, payload, { TTL: 60 * 60 * 12 });
        sent += 1;
      } catch (err: unknown) {
        const status =
          err && typeof err === 'object' && 'statusCode' in err
            ? Number((err as { statusCode: number }).statusCode)
            : 0;
        if (status === 404 || status === 410) {
          await PushSubscriptionModel.deleteOne({ endpoint: sub.endpoint });
          staleSubscriptionsRemoved += 1;
        }
      }
    })
  );

  return {
    configured: true,
    subscriptionCount: subs.length,
    sent,
    staleSubscriptionsRemoved,
  };
}