import { formatEventTitle } from '../motor-sesc/formatEventTitle';
import {
  bilheteriaDigitalStateListingUrl,
  type BilheteriaDigitalUf,
} from './bilheteriaDigitalConstants';
import { parseBilheteriaDigitalListingDateText } from './bilheteriaDigitalDateParse';
import {
  bilheteriaDigitalFetchText,
  sleepBilheteriaDigitalRateLimit,
} from './bilheteriaDigitalHttp';
import { parseBilheteriaDigitalCityLine } from './bilheteriaDigitalLocation';
import { parseBilheteriaDigitalEventDetailPage } from './parseBilheteriaDigitalEventDetailPage';
import { parseBilheteriaDigitalListingPage } from './parseBilheteriaDigitalListingPage';
import type { BilheteriaDigitalListingCard, BilheteriaDigitalNormalizedEvent } from './types';

export type BilheteriaDigitalCollectResult = {
  events: BilheteriaDigitalNormalizedEvent[];
  listed: number;
  detailErrors: number;
};

async function fetchStateListing(uf: BilheteriaDigitalUf | string): Promise<BilheteriaDigitalListingCard[]> {
  const url = bilheteriaDigitalStateListingUrl(uf);
  await sleepBilheteriaDigitalRateLimit();
  const html = await bilheteriaDigitalFetchText(url);
  return parseBilheteriaDigitalListingPage(html, uf);
}

export async function collectBilheteriaDigitalEventsForUf(
  uf: BilheteriaDigitalUf | string
): Promise<BilheteriaDigitalCollectResult> {
  const cards = await fetchStateListing(uf);
  const events: BilheteriaDigitalNormalizedEvent[] = [];
  let detailErrors = 0;
  const now = new Date();

  for (const card of cards) {
    try {
      await sleepBilheteriaDigitalRateLimit();
      const detailHtml = await bilheteriaDigitalFetchText(card.sourceUrl);
      const detail = parseBilheteriaDigitalEventDetailPage(detailHtml, {
        dateText: card.dateText,
        cityLine: card.cityLine,
        venuePreview: card.venuePreview,
        title: card.title,
      });

      const listingSchedule = card.dateText
        ? parseBilheteriaDigitalListingDateText(card.dateText, now)
        : null;
      const schedule = detail.schedule
        ? {
            start: detail.schedule.date,
            end: detail.schedule.endDate,
            timeTbd: detail.schedule.timeTbd,
          }
        : listingSchedule;

      if (!schedule || Number.isNaN(schedule.start.getTime())) {
        console.warn(
          `[collect:bilheteria_digital] skip ${card.sourceUrl}: data inválida (${card.dateText})`
        );
        continue;
      }

      const externalId = detail.eventoId?.trim() || card.slugExternalId;
      const cityFromListing = parseBilheteriaDigitalCityLine(card.cityLine);
      const title = formatEventTitle(card.title);

      events.push({
        externalId,
        eventoId: detail.eventoId,
        title,
        description: detail.description || title,
        date: schedule.start,
        endDate: schedule.end,
        timeTbd: schedule.timeTbd,
        cityLine: detail.cityLine || card.cityLine,
        municipalityName: detail.municipalityName || cityFromListing.municipalityName,
        stateUf: detail.stateUf || cityFromListing.stateUf || String(uf).toUpperCase(),
        citySlug: detail.citySlug || cityFromListing.citySlug,
        venueName: detail.venueName || card.venuePreview || 'Local a confirmar',
        address: detail.address,
        lat: detail.lat,
        lng: detail.lng,
        imageUrl: detail.imageUrl || card.imageUrl,
        sourceUrl: card.sourceUrl,
        priceText: detail.priceText,
        isFree: detail.isFree,
      });
    } catch (err: unknown) {
      detailErrors += 1;
      const message = err instanceof Error ? err.message : String(err);
      console.warn(`[collect:bilheteria_digital] detalhe falhou ${card.sourceUrl}: ${message}`);
    }
  }

  return { events, listed: cards.length, detailErrors };
}

export async function collectBilheteriaDigitalEvents(
  ufs: BilheteriaDigitalUf[] | string[]
): Promise<BilheteriaDigitalCollectResult> {
  const allEvents: BilheteriaDigitalNormalizedEvent[] = [];
  let listed = 0;
  let detailErrors = 0;

  for (const uf of ufs) {
    try {
      const result = await collectBilheteriaDigitalEventsForUf(uf);
      listed += result.listed;
      detailErrors += result.detailErrors;
      allEvents.push(...result.events);
      console.log(
        `[collect:bilheteria_digital] UF=${uf} listados=${result.listed} normalizados=${result.events.length} errosDetalhe=${result.detailErrors}`
      );
    } catch (err: unknown) {
      detailErrors += 1;
      const message = err instanceof Error ? err.message : String(err);
      console.warn(`[collect:bilheteria_digital] listagem UF=${uf} falhou: ${message}`);
    }
    await sleepBilheteriaDigitalRateLimit();
  }

  return { events: allEvents, listed, detailErrors };
}