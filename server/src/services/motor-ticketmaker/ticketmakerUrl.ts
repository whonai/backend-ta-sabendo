import { TICKETMAKER_VENDAS_ORIGIN } from './ticketmakerConstants';

const EVENT_PATH_RE =
  /^(?:https?:\/\/vendas\.ticketmaker\.com\.br)?(\/evento\/[a-z0-9\-]+\/\d+-\d+)\/?/i;

export type TicketmakerEventIds = {
  externalId: string;
  ct: string;
  cl: string;
};

export function stripTicketmakerUtmParams(rawUrl: string): string {
  try {
    const base = rawUrl.startsWith('http')
      ? rawUrl
      : `${TICKETMAKER_VENDAS_ORIGIN}${rawUrl.startsWith('/') ? '' : '/'}${rawUrl}`;
    const parsed = new URL(base);
    parsed.search = '';
    parsed.hash = '';
    const path = parsed.pathname.replace(/\/+$/, '');
    return `${TICKETMAKER_VENDAS_ORIGIN}${path}`;
  } catch {
    return rawUrl.split('?')[0]?.split('#')[0]?.trim() || rawUrl;
  }
}

export function parseTicketmakerEventPath(href: string): TicketmakerEventIds | null {
  const cleaned = stripTicketmakerUtmParams(href.trim());
  let path = cleaned;
  try {
    path = new URL(cleaned).pathname;
  } catch {
    path = cleaned;
  }
  const match = path.match(/\/evento\/[^/]+\/(\d+)-(\d+)/i);
  if (!match) return null;
  const ct = match[1]!;
  const cl = match[2]!;
  return { externalId: `${ct}-${cl}`, ct, cl };
}

export function canonicalTicketmakerEventUrl(href: string): string | null {
  const ids = parseTicketmakerEventPath(href);
  if (!ids) return null;
  const cleaned = stripTicketmakerUtmParams(href);
  try {
    const path = new URL(cleaned.startsWith('http') ? cleaned : `${TICKETMAKER_VENDAS_ORIGIN}${cleaned}`)
      .pathname;
    return `${TICKETMAKER_VENDAS_ORIGIN}${path.replace(/\/+$/, '')}`;
  } catch {
    const pathMatch = href.match(EVENT_PATH_RE);
    if (pathMatch?.[1]) return `${TICKETMAKER_VENDAS_ORIGIN}${pathMatch[1]}`;
    return null;
  }
}