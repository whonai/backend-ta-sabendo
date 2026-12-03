import { toAppEvent } from '../mappers';
import type { AppEvent } from '../types';
import { isNewlyPublished } from '../utils/publishTransition';
import { recordEventPushDispatch } from './push/recordEventPushDispatch';
import { notifyNewPublishedEvent } from './push/webPushService';

export { isNewlyPublished } from '../utils/publishTransition';

/** Fire-and-forget Web Push when an event becomes `published` (any admin path). */
export function notifyOnPublishTransition(
  previousStatus: string | undefined,
  updatedDoc: Record<string, unknown>
): void {
  const nextStatus = String(updatedDoc.status || '');
  if (!isNewlyPublished(previousStatus, nextStatus)) return;
  const published: AppEvent = {
    ...toAppEvent(updatedDoc),
    status: 'published',
  };
  void notifyNewPublishedEvent(published).then((dispatch) => {
    if (!dispatch.configured) return;
    void recordEventPushDispatch(published.id, dispatch);
  });
}