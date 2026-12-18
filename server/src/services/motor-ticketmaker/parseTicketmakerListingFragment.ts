import * as cheerio from 'cheerio';
import { canonicalTicketmakerEventUrl, parseTicketmakerEventPath } from './ticketmakerUrl';
import { ticketmakerListingFingerprint } from './ticketmakerContentHash';
import { ticketmakerLocationMatchesTargetCities } from './ticketmakerCityFilter';

export type TicketmakerListingStub = {
  externalId: string;
  canonicalUrl: string;
  title: string;
  locationText: string;
  scheduleLine: string;
  imageUrl?: string;
  contentHash: string;
};

function readCardLocation($: cheerio.CheerioAPI, card: cheerio.Element): string {
  const markerBlock = $(card).find('.fa-map-marker-alt').first().closest('.card-start');
  const text = markerBlock.length ? markerBlock.text() : $(card).find('.card-start').first().text();
  return text.replace(/\s+/g, ' ').trim();
}

function readScheduleLine($: cheerio.CheerioAPI, card: cheerio.Element): string {
  const lines = $(card)
    .find('.card-start')
    .map((_, el) => $(el).text().replace(/\s+/g, ' ').trim())
    .get();
  const schedule = lines.find((line) => /\bdez\b|\bjan\b|\d{1,2}/i.test(line) && !/map-marker/i.test(line));
  return schedule || lines[lines.length - 1] || '';
}

export function parseTicketmakerListingFragment(html: string): TicketmakerListingStub[] {
  const $ = cheerio.load(html);
  const byId = new Map<string, TicketmakerListingStub>();

  $('.card-hover').each((_, card) => {
    const href =
      $(card).find('a.stretched-link').attr('href') ||
      $(card).find('a[href*="/evento/"]').first().attr('href') ||
      '';
    const canonicalUrl = canonicalTicketmakerEventUrl(href);
    const parsed = parseTicketmakerEventPath(href);
    if (!canonicalUrl || !parsed) return;

    const title = $(card).find('h4').first().text().replace(/\s+/g, ' ').trim();
    const locationText = readCardLocation($, card);
    if (!ticketmakerLocationMatchesTargetCities(locationText)) return;

    const scheduleLine = readScheduleLine($, card);
    const imageUrl = $(card).find('.card-img-wrap img').attr('src')?.trim();
    const contentHash = ticketmakerListingFingerprint({
      title,
      locationText,
      scheduleLine,
      imageUrl,
    });

    byId.set(parsed.externalId, {
      externalId: parsed.externalId,
      canonicalUrl,
      title,
      locationText,
      scheduleLine,
      imageUrl,
      contentHash,
    });
  });

  return [...byId.values()];
}