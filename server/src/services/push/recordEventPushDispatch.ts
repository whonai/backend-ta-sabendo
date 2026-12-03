import EventModel from '../../models/event';
import type { EventPushDispatchResult } from './webPushService';

export async function recordEventPushDispatch(
  eventId: string,
  dispatch: Pick<EventPushDispatchResult, 'sent' | 'subscriptionCount'>
): Promise<{ eventPushNotifiedAt: string; eventPushLastSent: number; eventPushLastSubscriptionCount: number }> {
  const eventPushNotifiedAt = new Date().toISOString();
  const eventPushLastSent = dispatch.sent;
  const eventPushLastSubscriptionCount = dispatch.subscriptionCount;
  if (!eventId) {
    return { eventPushNotifiedAt, eventPushLastSent, eventPushLastSubscriptionCount };
  }
  await EventModel.findOneAndUpdate(
    { id: eventId },
    {
      $set: {
        eventPushNotifiedAt,
        eventPushLastSent,
        eventPushLastSubscriptionCount,
      },
    }
  );
  return { eventPushNotifiedAt, eventPushLastSent, eventPushLastSubscriptionCount };
}