import { detectSescIsFree } from '../motor-sesc/sescIsFree';

const PAID_TICKET_HOST =
  /eventim|feverup|ticketmaster|ingresso|sympla|blueticket|totalacesso|ticket360/i;

export function detectArenaFontenovaIsFree(
  description: string,
  title: string,
  ticketUrl?: string
): boolean {
  if (detectSescIsFree(description, title)) return true;
  if (/\b0800\b/.test(description)) return true;
  if (ticketUrl && PAID_TICKET_HOST.test(ticketUrl)) return false;
  if (!ticketUrl && /ingresso|bilheteria|setores e preços/i.test(description)) {
    return detectSescIsFree(description, title);
  }
  return false;
}

export function resolveArenaFontenovaPriceText(
  isFree: boolean,
  description: string,
  hasTicketUrl: boolean
): string {
  if (isFree) return 'Gratuito';
  if (/r\$\s*[\d.,]+/i.test(description)) {
    const match = description.match(/r\$\s*[\d.,]+/i);
    if (match) return `A partir de ${match[0].replace(/\s+/g, ' ')}`;
  }
  if (hasTicketUrl) return 'Ingressos';
  return 'Ingressos';
}