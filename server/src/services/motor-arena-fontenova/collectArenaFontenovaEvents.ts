import { formatEventTitle } from '../motor-sesc/formatEventTitle';
import { ARENA_FONTENOVA_AGENDA_URL } from './arenaFontenovaConstants';
import { parseArenaListingScheduleLine } from './arenaFontenovaDateParse';
import {
  arenaFontenovaFetchText,
  ARENA_FONTENOVA_DETAIL_PAGE_DELAY_MS,
  sleepMs,
} from './arenaFontenovaHttp';
import { detectArenaFontenovaIsFree, resolveArenaFontenovaPriceText } from './arenaFontenovaPricing';
import { fetchArenaTipoEventoSlugByPostId } from './fetchArenaTipoEventoByPostId';
import { parseArenaAgendaListingPage } from './parseArenaAgendaListingPage';
import { parseArenaEventDetailPage } from './parseArenaEventDetailPage';
import type { ArenaFontenovaNormalizedEvent } from './types';

export async function collectArenaFontenovaEvents(): Promise<ArenaFontenovaNormalizedEvent[]> {
  const [listingHtml, tipoByPostId] = await Promise.all([
    arenaFontenovaFetchText(ARENA_FONTENOVA_AGENDA_URL),
    fetchArenaTipoEventoSlugByPostId().catch(() => new Map<string, string>()),
  ]);

  const cards = parseArenaAgendaListingPage(listingHtml);
  const now = new Date();
  const events: ArenaFontenovaNormalizedEvent[] = [];

  for (const card of cards) {
    let detail;
    try {
      await sleepMs(ARENA_FONTENOVA_DETAIL_PAGE_DELAY_MS);
      const detailHtml = await arenaFontenovaFetchText(card.sourceUrl);
      detail = parseArenaEventDetailPage(detailHtml);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      console.warn(`[collect:arena-fontenova] detalhe falhou ${card.sourceUrl}: ${message}`);
    }

    const schedule =
      detail?.schedule ?? parseArenaListingScheduleLine(card.scheduleLine, now);
    if (!schedule || Number.isNaN(schedule.date.getTime())) {
      console.warn(
        `[collect:arena-fontenova] skip ${card.postId}: data inválida (${card.scheduleLine})`
      );
      continue;
    }

    const title = formatEventTitle(card.title);
    const description = (detail?.description || title).trim();
    const ticketUrl = detail?.ticketUrl || card.ticketUrl;
    const isFree = detectArenaFontenovaIsFree(description, title, ticketUrl);
    const priceText = resolveArenaFontenovaPriceText(isFree, description, Boolean(ticketUrl));

    events.push({
      externalId: card.postId,
      title,
      description,
      date: schedule.date,
      timeTbd: schedule.timeTbd,
      imageUrl: detail?.imageUrl || card.imageUrl,
      sourceUrl: card.sourceUrl,
      ticketUrl,
      tipoEventoSlug: tipoByPostId.get(card.postId),
      priceText,
      isFree,
    });
  }

  return events;
}