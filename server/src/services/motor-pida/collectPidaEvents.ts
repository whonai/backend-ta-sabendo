import { formatEventTitle } from '../motor-sesc/formatEventTitle';
import { detectSescIsFree } from '../motor-sesc/sescIsFree';
import { PIDA_EVENTOS_LISTING_URL } from './pidaConstants';
import { parsePidaCompactDateToken } from './pidaDateParse';
import {
  PIDA_DETAIL_PAGE_DELAY_MS,
  pidaFetchText,
  sleepMs,
} from './pidaHttp';
import { parsePidaEventDetailPage } from './parsePidaEventDetailPage';
import { parsePidaEventosListingPage } from './parsePidaEventosListingPage';
import type { PidaNormalizedEvent } from './types';

export async function collectPidaEvents(): Promise<PidaNormalizedEvent[]> {
  const listingHtml = await pidaFetchText(PIDA_EVENTOS_LISTING_URL);
  const cards = parsePidaEventosListingPage(listingHtml);
  const now = new Date();
  const events: PidaNormalizedEvent[] = [];

  for (const card of cards) {
    let detail;
    try {
      await sleepMs(PIDA_DETAIL_PAGE_DELAY_MS);
      const detailHtml = await pidaFetchText(card.sourceUrl);
      detail = parsePidaEventDetailPage(detailHtml);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      console.warn(`[collect:pida] detalhe falhou ${card.sourceUrl}: ${message}`);
    }

    const schedule =
      detail?.schedule ?? parsePidaCompactDateToken(card.dateToken, now);
    if (!schedule || Number.isNaN(schedule.date.getTime())) {
      console.warn(
        `[collect:pida] skip ${card.externalId}: data inválida (${card.dateToken})`
      );
      continue;
    }

    const title = formatEventTitle(card.title);
    const description = (detail?.description || title).trim();
    const ticketUrl = detail?.ticketUrl;
    const isFree = detectSescIsFree(`${description} ${title}`, card.sourceUrl);

    events.push({
      externalId: card.externalId,
      title,
      description,
      date: schedule.date,
      timeTbd: schedule.timeTbd,
      locationText: card.locationText,
      imageUrl: detail?.imageUrl || card.imageUrl,
      sourceUrl: card.sourceUrl,
      ticketUrl,
      isFree,
    });
  }

  return events;
}