/**
 * Separa metadados colados no título (ex.: listagem Shotgun com `|` entre nome, data, gênero, preço e local).
 * Usado antes de `sanitizeEventTitle` e para preencher campos do draft na ingestão.
 */

const PIPE_SEGMENT_SPLIT_RE = /\s*\|\s*/;

const WEEKDAY_PT_FRAGMENT =
  '(?:segunda|ter[cç]a|quarta|quinta|sexta|s[aá]bado|domingo)(?:-feira)?';

const MONTH_PT_FRAGMENT =
  'janeiro|fevereiro|mar[cç]o|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro';

const SCHEDULE_SEGMENT_RE = new RegExp(
  `^(?:${WEEKDAY_PT_FRAGMENT}\\s+)?(?:\\d{1,2}\\s+(?:de\\s+)?(?:${MONTH_PT_FRAGMENT})|(?:${WEEKDAY_PT_FRAGMENT})(?:\\s+dia)?|\\d{1,2}[/.-]\\d{1,2}(?:[/.-]\\d{2,4})?)(?:[^|]{0,40})?$`,
  'iu',
);

const PRICE_SEGMENT_RE =
  /^(?:R\$\s*[\d.,]+(?:\s*[-–]\s*R\$\s*[\d.,]+)?|a\s+partir\s+(?:de\s+)?R\$\s*[\d.,]+|gr[aá]tis|gratuito|entrada\s+franca|free\b|ingresso[s]?\s+(?:a\s+partir\s+)?(?:de\s+)?R?\$?\s*[\d.,]+)/iu;

const GENRE_SEGMENT_RE =
  /^(?:(?:tech(?:no)?|house|samba|pagode|forr[oó]|funk|trap|hip[\s-]?hop|mpb|rock|pop|eletr[oô]ni(?:ca|co)|afro(?:beat)?|reggae|jazz|blues|sertanejo|ax[eé]|arrocha|psytrance|trance|dnb|drum\s*(?:&|e)\s*bass|indie|gospel|bossa(?:\s*nova)?)(?:\s*[·/&]\s*)?)+$/iu;

export type DetachedTitleMetadata = {
  headline: string;
  priceLabel?: string;
  genreTags: string[];
  venueHint?: string;
  scheduleSnippet?: string;
};

function normalizePriceSegment(segment: string): string {
  const s = segment.trim();
  if (/^gr[aá]tis|gratuito|entrada\s+franca|free\b/i.test(s)) return 'Gratuito';
  if (/^R\$/i.test(s)) return s.replace(/\s+/g, ' ');
  if (/^ingresso/i.test(s)) return s.replace(/\s+/g, ' ');
  return s;
}

function segmentLooksLikeSchedule(segment: string): boolean {
  const s = segment.trim();
  if (!s) return false;
  if (SCHEDULE_SEGMENT_RE.test(s)) return true;
  return /\d{1,2}:\d{2}/.test(s) && /\d{1,2}/.test(s);
}

function segmentLooksLikePrice(segment: string): boolean {
  return PRICE_SEGMENT_RE.test(segment.trim());
}

function segmentLooksLikeGenre(segment: string): boolean {
  const s = segment.trim();
  if (!s || s.length > 48) return false;
  if (segmentLooksLikeSchedule(s) || segmentLooksLikePrice(s)) return false;
  const words = s.split(/\s+/);
  if (words.length > 4) return false;
  return GENRE_SEGMENT_RE.test(s);
}

function segmentLooksLikeVenue(segment: string, headline: string): boolean {
  const s = segment.trim();
  if (!s || s.length < 3 || s.length > 120) return false;
  if (segmentLooksLikeSchedule(s) || segmentLooksLikePrice(s) || segmentLooksLikeGenre(s)) {
    return false;
  }
  const headlineKey = headline.trim().toLowerCase();
  const segKey = s.toLowerCase();
  if (segKey === headlineKey) return false;
  if (headlineKey.includes(segKey) || segKey.includes(headlineKey)) return true;
  return /\b(?:bar|club|pub|arena|teatro|centro|balne[aá]rio|casa|space|park|pub|lounge|warehouse)\b/i.test(s);
}

export function detachGluedMetadataFromRawTitle(raw: string): DetachedTitleMetadata {
  const text = raw.replace(/\s+/g, ' ').trim();
  if (!text || !PIPE_SEGMENT_SPLIT_RE.test(text)) {
    return { headline: text, genreTags: [] };
  }

  const parts = text.split(PIPE_SEGMENT_SPLIT_RE).map((p) => p.trim()).filter(Boolean);
  if (parts.length <= 1) {
    return { headline: text, genreTags: [] };
  }

  const headline = parts[0]!;
  const detached: DetachedTitleMetadata = { headline, genreTags: [] };

  for (let i = 1; i < parts.length; i++) {
    const seg = parts[i]!;
    if (segmentLooksLikePrice(seg)) {
      if (!detached.priceLabel) detached.priceLabel = normalizePriceSegment(seg);
      continue;
    }
    if (segmentLooksLikeSchedule(seg)) {
      if (!detached.scheduleSnippet) detached.scheduleSnippet = seg;
      continue;
    }
    if (segmentLooksLikeGenre(seg)) {
      detached.genreTags.push(seg);
      continue;
    }
    if (segmentLooksLikeVenue(seg, headline)) {
      if (!detached.venueHint) detached.venueHint = seg;
    }
  }

  return detached;
}