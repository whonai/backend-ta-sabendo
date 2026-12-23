import type { Page } from 'playwright';
import type { NormalizedSymplaEvent } from './types.js';
import { extractSymplaEventsFromApiJson } from './symplaApiEventParser.js';
import { symplaExternalIdFromUrl } from './symplaUrl.js';

/** Hidrata evento a partir do `__NEXT_DATA__` (domínio Bileto e páginas Next do Sympla). */
export async function readSymplaEventFromNextData(
  page: Page,
  ticketUrl: string,
  citySlug: string,
  scrapedAtIso: string
): Promise<NormalizedSymplaEvent | null> {
  const nextJson = await page.evaluate(() => {
    const script = document.querySelector('script#__NEXT_DATA__');
    if (!script?.textContent) return null;
    try {
      return JSON.parse(script.textContent) as unknown;
    } catch {
      return null;
    }
  });
  if (nextJson == null) return null;

  const events = extractSymplaEventsFromApiJson(nextJson, citySlug, scrapedAtIso);
  if (!events.length) return null;

  const externalId = symplaExternalIdFromUrl(ticketUrl);
  if (externalId) {
    const direct = events.find((event) => event.external_id === externalId);
    if (direct) return direct;
  }
  return events[0] ?? null;
}