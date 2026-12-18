import { createHash } from 'node:crypto';

export function ticketmakerListingFingerprint(parts: {
  title: string;
  locationText: string;
  scheduleLine: string;
  imageUrl?: string;
}): string {
  const payload = [
    parts.title.trim(),
    parts.locationText.trim(),
    parts.scheduleLine.trim(),
    (parts.imageUrl || '').trim(),
  ].join('|');
  return createHash('sha256').update(payload).digest('hex').slice(0, 24);
}