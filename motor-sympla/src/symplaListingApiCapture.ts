import type { Page } from 'playwright';
import type { Log } from 'crawlee';
import type { NormalizedSymplaEvent } from './types.js';
import { extractSymplaEventsFromApiJson, sortSymplaEventsByStartDate } from './symplaApiEventParser.js';
import type { SymplaListingEarlyStop } from './symplaListingEarlyStop.js';
import type { SymplaCollectDateWindow } from './symplaCollectFilter.js';
import { classifySymplaListingEvent } from './symplaListingIngest.js';
import { normalizeSymplaEventUrl } from './symplaUrl.js';
import { isSymplaTracedExternalId, symplaTraceLog } from './symplaTraceExternalId.js';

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
    if (value.includes('/evento/') || /bileto\.sympla\.com\.br\/event\/\d+/i.test(value)) {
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
      if (typeof v === 'string' && (v.includes('/evento/') || /bileto\.sympla\.com\.br\/event\/\d+/i.test(v))) {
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
  /** URLs já aprovadas na curadoria de listagem (só estas devem ir para fila de páginas). */
  addUrls: (urls: string[]) => void;
  addEvents?: (events: NormalizedSymplaEvent[]) => void;
  onListingRejected?: (event: NormalizedSymplaEvent, reason: string) => void;
  onListingQuarantined?: (event: NormalizedSymplaEvent, filterReason: string) => void;
  onHttpStatus?: (status: number, url: string, contentType: string) => void;
  citySlug: string;
  scrapedAtIso: string;
  listingDateWindow: SymplaCollectDateWindow;
  listingEarlyStop: SymplaListingEarlyStop;
  log: Log;
  traceExternalIds?: Set<string>;
};

export function attachSymplaListingResponseListener(page: Page, sink: SymplaApiCaptureSink): void {
  if (wiredPages.has(page)) return;
  wiredPages.add(page);

  page.on('response', (response) => {
    void (async () => {
      try {
        const url = response.url();
        const status = response.status();
        const contentType = response.headers()['content-type'] ?? '';
        sink.onHttpStatus?.(status, url, contentType);
        if (status < 200 || status >= 300) return;
        if (!looksLikeSymplaListingApi(url, contentType)) return;

        const json: unknown = await response.json();
        const apiEvents = sortSymplaEventsByStartDate(
          extractSymplaEventsFromApiJson(json, sink.citySlug, sink.scrapedAtIso)
        );
        const keptEvents: NormalizedSymplaEvent[] = [];
        const keptUrls: string[] = [];
        let rejected = 0;
        let quarantined = 0;
        const traced = sink.traceExternalIds ?? new Set<string>();
        for (const raw of apiEvents) {
          if (sink.listingEarlyStop.tripped && isSymplaTracedExternalId(raw.external_id, traced)) {
            symplaTraceLog(
              traced,
              raw.external_id,
              'api_early_stop',
              `tripped antes do card; start=${raw.start_date}`
            );
          }
          sink.listingEarlyStop.observeStartDate(raw.start_date, sink.listingDateWindow);
          if (sink.listingEarlyStop.tripped) break;
          const verdict = classifySymplaListingEvent(raw, {
            dateWindow: sink.listingDateWindow,
            targetCitySlug: sink.citySlug,
          });
          if (isSymplaTracedExternalId(raw.external_id, traced)) {
            const tag =
              verdict.action === 'keep'
                ? 'keep'
                : verdict.action === 'reject'
                  ? verdict.reason
                  : verdict.filterReason;
            symplaTraceLog(traced, raw.external_id, 'api_listagem_verdict', tag);
          }
          if (verdict.action === 'reject') {
            rejected += 1;
            sink.onListingRejected?.(raw, verdict.reason);
            continue;
          }
          if (verdict.action === 'quarantine') {
            quarantined += 1;
            sink.onListingQuarantined?.(verdict.event, verdict.filterReason);
            continue;
          }
          keptEvents.push(verdict.event);
          keptUrls.push(verdict.event.ticket_url);
        }
        if (keptEvents.length > 0 && sink.addEvents) {
          sink.log.info(
            `[Sympla API] +${keptEvents.length} evento(s) na curadoria (${rejected} descartados, ${quarantined} quarentena) ← ${url.slice(0, 100)}`
          );
          sink.addEvents(keptEvents);
        }
        const discoveredUrls = extractEventUrlsFromSymplaApiJson(json);
        const mergedUrls = [...new Set([...keptUrls, ...discoveredUrls])];
        if (mergedUrls.length > 0) {
          sink.addUrls(mergedUrls);
        }
        if (keptUrls.length > 0) {
          sink.log.info(`[Sympla API] +${keptUrls.length} link(s) elegíveis ← ${url.slice(0, 100)}`);
        } else if (apiEvents.length === 0) {
          sink.log.debug(`[Sympla API] JSON sem eventos ← ${url.slice(0, 120)}`);
        } else if (rejected > 0 || quarantined > 0) {
          sink.log.info(
            `[Sympla API] ${rejected} descartado(s), ${quarantined} quarentena na listagem ← ${url.slice(0, 100)}`
          );
        }
      } catch {
        /* corpo não-JSON ou stream já consumido */
      }
    })();
  });
}