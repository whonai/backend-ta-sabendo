import * as cheerio from 'cheerio';
import { parsePidaDetailDateText } from './pidaDateParse';
import { absolutizePidaUrl } from './pidaUrl';

export type PidaEventDetailPage = {
  description: string;
  schedule?: { date: Date; timeTbd: boolean };
  ticketUrl?: string;
  imageUrl?: string;
};

const TICKET_HREF = /ingresso|ticket|vendas\.|sympla|eventim|fieltorcedor|ingressosimples/i;

export function parsePidaEventDetailPage(html: string): PidaEventDetailPage {
  const $ = cheerio.load(html);
  const $main = $('main').first();
  const $article = $main.find('section.page-evento-nova').first();

  const paragraphs: string[] = [];
  $article.find('p').each((_, el) => {
    const text = $(el).text().replace(/\s+/g, ' ').trim();
    if (text) paragraphs.push(text);
  });
  const description = paragraphs.join('\n\n').trim().slice(0, 4_000);

  const dateText =
    $main.find('section.destaque span.detalhes').first().text().trim() ||
    $main
      .find('span.detalhes')
      .filter((_, el) => /\d{1,2}\/\d{1,2}\/\d{4}/.test($(el).text()))
      .first()
      .text()
      .trim();

  const schedule = dateText ? parsePidaDetailDateText(dateText, description) ?? undefined : undefined;

  let ticketUrl: string | undefined;
  $article.find('a[href]').each((_, anchor) => {
    if (ticketUrl) return;
    const href = absolutizePidaUrl($(anchor).attr('href'));
    if (href && TICKET_HREF.test(href)) {
      ticketUrl = href;
    }
  });

  const ogImage = $('meta[property="og:image"]').attr('content')?.trim();
  const hero = $main.find('section.destaque img, section.page-evento-nova img').first().attr('src')?.trim();
  const imageUrl = absolutizePidaUrl(ogImage) || absolutizePidaUrl(hero);

  return { description, schedule, ticketUrl, imageUrl };
}