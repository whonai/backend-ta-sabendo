import type { Page } from 'playwright';
import type { Log } from 'crawlee';
import type { NormalizedSymplaEvent } from './types.js';
import { extractSymplaEventsFromApiJson } from './symplaApiEventParser.js';
import { normalizeSymplaEventUrl } from './symplaUrl.js';

const API_URL_HINT =
  /discovery-bff\/search|discovery-bff|\/search\/|search|events|algolia|event-list|discover|catalog|\/v1\/|\/v2\/|graphql/i;

const wiredPages = new WeakSet<Page>();

export function looksLikeSymplaListingApi(url: string, contentType: string): boolean {
  if (!contentType.toLowerCase().includes('application/json')) return false;
  if (!/sympla\.com\.br|sympla\.com/i.test(url)) return false;
  return API_URL_HINT.test(url);
}

function eventUrlFromSlugId(slug: string, id: string | number): string | null {
  const cleanSlug = slug.trim().replace(/^\/+|\/+$/g, '');
  const idStr = String(id).trim();
  if (!cleanSlug || !/^\d+$/.test(idStr)) return null;
  return normalizeSymplaEventUrl(`https://www.sympla.com.br/evento/${cleanSlug}/${idStr}`);
}

function walkSymplaJson(value: unknown, out: Set<string>): void {
  if (value == null) return;

  if (typeof value === 'string') {
    if (value.includes('/evento/')) {
      const normalized = normalizeSymplaEventUrl(value);
      if (normalized) out.add(normalized);
    }
    return;
  }

  if (Array.isArray(value)) {
    for (const item of value) walkSymplaJson(item, out);
    return;
  }

  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    const slug =
      (typeof obj.slug === 'string' && obj.slug) ||
      (typeof obj.event_slug === 'string' && obj.event_slug) ||
      (typeof obj.url_slug === 'string' && obj.url_slug) ||
      null;
    const id = obj.id ?? obj.event_id ?? obj.eventId;
    if (slug && (typeof id === 'string' || typeof id === 'number')) {
      const built = eventUrlFromSlugId(slug, id);
      if (built) out.add(built);
    }

    for (const key of ['url', 'event_url', 'ticket_url', 'link', 'permalink'] as const) {
      const v = obj[key];
      if (typeof v === 'string' && v.includes('/evento/')) {
        const normalized = normalizeSymplaEventUrl(v);
        if (normalized) out.add(normalized);
      }
    }

    for (const v of Object.values(obj)) walkSymplaJson(v, out);
  }
}

export function extractEventUrlsFromSymplaApiJson(json: unknown): string[] {
  const found = new Set<string>();
  walkSymplaJson(json, found);
  return [...found];
}

export type SymplaApiCaptureSink = {
  addUrls: (urls: string[]) => void;
  addEvents?: (events: NormalizedSymplaEvent[]) => void;
  onHttpStatus?: (status: number, url: string) => void;
  citySlug: string;
  scrapedAtIso: string;
  log: Log;
};

export function attachSymplaListingResponseListener(page: Page, sink: SymplaApiCaptureSink): void {
  if (wiredPages.has(page)) return;
  wiredPages.add(page);

  page.on('response', (response) => {
    void (async () => {
      try {
        const url = response.url();
        const status = response.status();
        sink.onHttpStatus?.(status, url);
        const contentType = response.headers()['content-type'] ?? '';
        if (status < 200 || status >= 300) return;
        if (!looksLikeSymplaListingApi(url, contentType)) return;

        const json: unknown = await response.json();
        const apiEvents = extractSymplaEventsFromApiJson(json, sink.citySlug, sink.scrapedAtIso);
        if (apiEvents.length > 0 && sink.addEvents) {
          sink.log.info(`[Sympla API] +${apiEvents.length} evento(s) detalhados ← ${url.slice(0, 120)}`);
          sink.addEvents(apiEvents);
        }
        const urls = extractEventUrlsFromSymplaApiJson(json);
        if (urls.length > 0) {
          sink.log.info(`[Sympla API] +${urls.length} link(s) ← ${url.slice(0, 120)}`);
          sink.addUrls(urls);
        } else if (apiEvents.length === 0) {
          sink.log.debug(`[Sympla API] JSON sem eventos ← ${url.slice(0, 120)}`);
        }
      } catch {
        /* corpo não-JSON ou stream já consumido */
      }
    })();
  });
}