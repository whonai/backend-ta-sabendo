import fs from 'fs/promises';
import path from 'path';
import {
  parseTicketmakerEventDetailPage,
  readTicketmakerDetailDescriptionText,
} from '../services/motor-ticketmaker/parseTicketmakerEventDetail';
import { mapTicketmakerEventToEventDraft } from '../services/motor-ticketmaker/mapTicketmakerEventToEventDoc';
import { ticketmakerListingFingerprint } from '../services/motor-ticketmaker/ticketmakerContentHash';
import { listMissingEventPublishFields } from '../services/events/validateEventForPublish';
import * as cheerio from 'cheerio';

const FIXTURE_SLUG = 'depois-da-fe-edicao-bonfim-2027';
const FIXTURE_CANONICAL = `https://vendas.ticketmaker.com.br/evento/${FIXTURE_SLUG}/29812-441`;

async function loadFixtureHtml(slug: string): Promise<string> {
  const filePath = path.join(
    process.cwd(),
    'fixtures',
    'ticketmaker',
    `${slug}.html`
  );
  return fs.readFile(filePath, 'utf8');
}

async function main(): Promise<void> {
  process.env.TICKETMAKER_DRY_RUN = '1';
  const slug = process.argv[2]?.trim() || FIXTURE_SLUG;

  const html = await loadFixtureHtml(slug);
  const detail = parseTicketmakerEventDetailPage(html, FIXTURE_CANONICAL);
  if (!detail) {
    console.error('[dry-run:ticketmaker-artists] parse do fixture falhou');
    process.exitCode = 1;
    return;
  }

  const $ = cheerio.load(html);
  const descriptionFull = readTicketmakerDetailDescriptionText($, detail.title);
  console.log(
    `[dry-run:ticketmaker-artists] fixture=${slug} descriptionChars=${descriptionFull.length}`
  );

  const contentHash = ticketmakerListingFingerprint({
    title: detail.title,
    locationText: detail.locationText,
    scheduleLine: detail.scheduleText,
    imageUrl: detail.imageUrl,
  });

  const nowIso = new Date().toISOString();
  const mapped = await mapTicketmakerEventToEventDraft(
    {
      externalId: '29812-441',
      title: detail.title,
      description: detail.description,
      date: detail.startDate,
      endDate: detail.endDate,
      timeTbd: detail.timeTbd,
      imageUrl: detail.imageUrl,
      sourceUrl: detail.sourceUrl,
      locationText: detail.locationText,
      citySlug: 'salvador-ba',
      venueName: 'Campo Grande - Bonfim',
      address: detail.locationText,
      lat: detail.lat,
      lng: detail.lng,
      isFree: false,
      priceText: 'Ingressos',
      contentHash,
    },
    nowIso
  );

  if (mapped.outcome === 'skipped') {
    console.error('[dry-run:ticketmaker-artists] skip:', mapped.skipReason);
    process.exitCode = 1;
    return;
  }

  const missing = listMissingEventPublishFields(mapped.draft);
  if (mapped.draft.status === 'published' && missing.length > 0) {
    console.error('[dry-run:ticketmaker-artists] contrato inválido:', missing.join(', '));
    process.exitCode = 1;
  }

  console.log(JSON.stringify(mapped.draft, null, 2));
}

main().catch((err: unknown) => {
  console.error('[dry-run:ticketmaker-artists] falha:', err);
  process.exit(1);
});