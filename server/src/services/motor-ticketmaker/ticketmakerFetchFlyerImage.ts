import { ticketmakerFetchResponse } from './ticketmakerHttp';

const MAX_FLYER_BYTES = 12 * 1024 * 1024;

export async function fetchTicketmakerFlyerImageBuffer(
  imageUrl: string
): Promise<Buffer | null> {
  const url = imageUrl.trim();
  if (!url.startsWith('http')) return null;
  try {
    const response = await ticketmakerFetchResponse(url, {
      timeoutMs: 20_000,
      throwOnHttpError: false,
    });
    if (!response.ok) return null;
    const buf = Buffer.from(await response.arrayBuffer());
    if (buf.length < 64 || buf.length > MAX_FLYER_BYTES) return null;
    return buf;
  } catch {
    return null;
  }
}