import type { GeminiFlyerExtractedFields } from './flyerIaExtractedFields';

const GENERIC_NOTICE_TEXT_RE =
  /\b(assinatura|apoie|apoiador|seja\s+membro|membro\s+do\s+clube|link\s+na\s+bio|pix\s+para|doe\s+para|crowdfunding|vaquinha|patroc[ií]nio|patrocinador)\b/i;

const GENERIC_REVIEW_RE =
  /\b(aviso\s+gen[eé]rico|n[aã]o\s+[eé]\s+evento|sem\s+evento|post\s+de\s+apoio|retrospectiv|agradecimento\s+aos\s+seguidores)\b/i;

function haystackFromRow(row: GeminiFlyerExtractedFields): string {
  return [row.title, row.description, row.reviewReason, row.venueName, ...row.artists]
    .filter(Boolean)
    .join(' ')
    .trim();
}

/** Divulgação/apoio sem programação — não deve virar pendência na ingestão automática. */
export function isFlyerGenericNonEventRow(row: GeminiFlyerExtractedFields): boolean {
  if (row.confidence === 'high') {
    return false;
  }

  const hay = haystackFromRow(row);
  if (hay.length < 4) {
    return row.confidence === 'low';
  }

  if (GENERIC_NOTICE_TEXT_RE.test(hay) || GENERIC_REVIEW_RE.test(hay)) {
    return true;
  }

  if (row.confidence === 'low' && !row.date.trim() && row.artists.length === 0) {
    return GENERIC_REVIEW_RE.test(String(row.reviewReason || ''));
  }

  return false;
}

export function partitionFlyerExtractRows(rows: GeminiFlyerExtractedFields[]): {
  events: GeminiFlyerExtractedFields[];
  genericDiscarded: GeminiFlyerExtractedFields[];
} {
  const events: GeminiFlyerExtractedFields[] = [];
  const genericDiscarded: GeminiFlyerExtractedFields[] = [];
  for (const row of rows) {
    if (isFlyerGenericNonEventRow(row)) {
      genericDiscarded.push(row);
    } else {
      events.push(row);
    }
  }
  return { events, genericDiscarded };
}