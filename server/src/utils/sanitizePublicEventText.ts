import { detachGluedMetadataFromRawTitle } from './detachGluedEventTitleMetadata';
import { stripGluedSuffixFromEventTitle } from './stripGluedSuffixFromEventTitle';

/** Higienização de título e descrição para API pública e extração (espelha o app). */

export { detachGluedMetadataFromRawTitle } from './detachGluedEventTitleMetadata';
export type { DetachedTitleMetadata } from './detachGluedEventTitleMetadata';

const PT_TITLE_STOPWORDS = new Set([
  'a', 'ao', 'aos', 'as', 'com', 'da', 'das', 'de', 'do', 'dos', 'e', 'em',
  'na', 'nas', 'no', 'nos', 'o', 'os', 'para', 'por', 'sem', 'um', 'uma', 'à', 'às',
]);

const EVENT_COPY_ACRONYMS = new Set([
  'AC/DC', 'BA', 'CFFB', 'DJ', 'EDM', 'FSA', 'II', 'III', 'LGBTQIA+', 'MC', 'MPB',
  'R&B', 'SESC', 'SENAC', 'UEFS', 'VIP',
]);

const PROMO_NOISE_PATTERNS: RegExp[] = [
  /\bingressos?\s+(?:no\s+)?link\s+(?:da\s+)?bio\b/giu,
  /\blink\s+(?:na\s+)?bio\b/giu,
  /\bchama(?:\s+no)?\s+direct\b/giu,
  /\bmande(?:\s+)?(?:um\s+)?direct\b/giu,
  /\bn[aã]o\s+fique\s+de\s+fora!*/giu,
  /\bgaranta\s+j[aá]\s+(?:o\s+)?seu\b/giu,
  /\bvagas?\s+limitadas?\b/giu,
  /\bcompre\s+j[aá]\b/giu,
  /\breserve\s+j[aá]\b/giu,
  /\bconfira\s+(?:no\s+)?(?:link|stories)\b/giu,
  /\bsiga\s+@/giu,
];

const WEEKDAY_PT_FRAGMENT =
  '(?:segunda|ter[cç]a|quarta|quinta|sexta|s[aá]bado|domingo)(?:-feira)?';

const MONTH_PT_FRAGMENT =
  'janeiro|fevereiro|mar[cç]o|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro';

const TITLE_SCHEDULE_SUFFIX_RES: RegExp[] = [
  new RegExp(
    `\\s*[-–—|]\\s*(?:${WEEKDAY_PT_FRAGMENT}\\s*)?(?:dia\\s+)?\\d{1,2}[/.\\-]\\d{1,2}(?:[/.\\-]\\d{2,4})?(?:\\s*(?:às?|as|@)\\s*\\d{1,2}(?::\\d{2})?\\s*h?)?\\s*$`,
    'iu',
  ),
  /\s*\(\s*\d{1,2}[/.-]\d{1,2}(?:[/.-]\d{2,4})?\s*(?:às?|as)?\s*\d{0,2}:?\d{0,2}\s*h?\s*\)\s*$/iu,
  /\s+[-–—]\s*\d{1,2}(?::\d{2})?\s*h\s*$/iu,
];

function letterCaseCounts(text: string): { lower: number; upper: number } {
  let lower = 0;
  let upper = 0;
  for (const ch of text) {
    if (!/\p{L}/u.test(ch)) continue;
    if (ch === ch.toUpperCase() && ch !== ch.toLowerCase()) upper += 1;
    else lower += 1;
  }
  return { lower, upper };
}

function isAllUppercaseLetters(text: string): boolean {
  const { lower, upper } = letterCaseCounts(text);
  return upper > 0 && lower === 0;
}

function shouldNormalizeToReadableCase(text: string): boolean {
  const { lower, upper } = letterCaseCounts(text);
  if (upper === 0) return false;
  return lower === 0 || upper > lower * 1.5;
}

function acronymForToken(letters: string): string | null {
  const upper = letters.toLocaleUpperCase('pt-BR');
  if (EVENT_COPY_ACRONYMS.has(upper)) return upper;
  return null;
}

function capitalizeTitleWordPart(letters: string, phraseStart: boolean): string {
  if (!letters) return letters;
  const acronym = acronymForToken(letters);
  if (acronym) return acronym;
  const lower = letters.toLocaleLowerCase('pt-BR');
  if (!phraseStart && PT_TITLE_STOPWORDS.has(lower)) return lower;
  return lower.charAt(0).toLocaleUpperCase('pt-BR') + lower.slice(1);
}

function capitalizeTitleToken(raw: string, phraseStart: boolean): string {
  const match = raw.match(/^([^\p{L}]*)(.+?)([^\p{L}]*)$/u);
  if (!match) return raw;
  const [, lead, core, trail] = match;
  const hyphenParts = core.split('-');
  const formattedCore = hyphenParts
    .map((part, index) => {
      const partMatch = part.match(/^([\p{L}\p{M}'-]*)(.*)$/u);
      if (!partMatch) return part;
      const [, letters, rest] = partMatch;
      if (!letters) return part;
      return capitalizeTitleWordPart(letters, phraseStart && index === 0) + rest;
    })
    .join('-');
  return `${lead}${formattedCore}${trail}`;
}

function formatAllCapsToTitleCase(title: string): string {
  const tokens = title.split(/(\s+)/);
  let phraseStart = true;
  const out: string[] = [];
  for (const token of tokens) {
    if (/^\s+$/.test(token)) {
      out.push(token);
      continue;
    }
    if (token.trim() === '&') {
      out.push(token);
      phraseStart = true;
      continue;
    }
    out.push(capitalizeTitleToken(token, phraseStart));
    phraseStart = /:\s*$/.test(token);
    if (!phraseStart) phraseStart = false;
  }
  return out.join('');
}

const TITLE_MAJOR_SEGMENT_SPLIT = /(\s+[–—|-]\s+)/u;

/** Horários OCR: `15H30` / `18H` → `15h30` / `18h`. */
function normalizeTimeMarkersInTitle(text: string): string {
  return text
    .replace(/(\d{1,2})H(\d{2})/giu, '$1h$2')
    .replace(/(\d{1,2})H/giu, '$1h');
}

function normalizeCapsHeavyFragment(fragment: string): string {
  const withTimes = normalizeTimeMarkersInTitle(fragment);
  const core = withTimes.trim();
  if (!core) return withTimes;

  if (shouldNormalizeToReadableCase(core)) {
    const normalized = normalizeTimeMarkersInTitle(formatAllCapsToTitleCase(core));
    return withTimes.replace(core, normalized);
  }

  const colonMatch = withTimes.match(/^([\s\S]*?)(:\s*)([\s\S]+)$/u);
  if (!colonMatch) return withTimes;

  const [, head, colonGap, tail] = colonMatch;
  const tailCore = tail.trim();
  if (!tailCore || !shouldNormalizeToReadableCase(tailCore)) return withTimes;

  const tailNorm = normalizeTimeMarkersInTitle(formatAllCapsToTitleCase(tailCore));
  return `${head}${colonGap}${tail.replace(tailCore, tailNorm)}`;
}

function capitalizeSentenceWord(letters: string, sentenceStart: boolean): string {
  if (!letters) return letters;
  const acronym = acronymForToken(letters);
  if (acronym) return acronym;
  const lower = letters.toLocaleLowerCase('pt-BR');
  if (!sentenceStart && PT_TITLE_STOPWORDS.has(lower)) return lower;
  return lower.charAt(0).toLocaleUpperCase('pt-BR') + lower.slice(1);
}

function formatTokenToSentenceCase(raw: string, sentenceStart: boolean): string {
  const match = raw.match(/^([^\p{L}]*)([\p{L}\p{M}]+)([^\p{L}]*)$/u);
  if (!match) return raw;
  const [, lead, letters, trail] = match;
  return `${lead}${capitalizeSentenceWord(letters, sentenceStart)}${trail}`;
}

function formatAllCapsToSentenceCase(text: string): string {
  const parts = text.split(/([.!?]+\s*)/);
  return parts
    .map((part, index) => {
      if (index % 2 === 1) return part;
      if (!part.trim()) return part;
      let sentenceStart = true;
      return part
        .split(/(\s+)/)
        .map((token) => {
          if (/^\s+$/.test(token)) return token;
          const out = formatTokenToSentenceCase(token, sentenceStart);
          sentenceStart = false;
          return out;
        })
        .join('');
    })
    .join('');
}

export function formatEventTitle(title: string): string {
  const pieces = title.split(TITLE_MAJOR_SEGMENT_SPLIT);
  const joined = pieces
    .map((piece) => {
      if (/^\s+[–—|-]\s+$/u.test(piece)) return piece;
      return normalizeCapsHeavyFragment(piece);
    })
    .join('');
  return normalizeTimeMarkersInTitle(joined);
}

const BR_UF_CODES = new Set([
  'AC', 'AL', 'AM', 'AP', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MG', 'MS', 'MT',
  'PA', 'PB', 'PE', 'PI', 'PR', 'RJ', 'RN', 'RO', 'RR', 'RS', 'SC', 'SE', 'SP', 'TO',
]);

const VENUE_MAJOR_SEGMENT_SPLIT = /(\s*(?:\+|\/|\|)\s*|\s+[–—|-]\s+)/u;

const ADDRESS_CEP_TOKEN_RE = /^\d{5}[\s–—-]?\d{3}$/;

function isBrazilianUfToken(word: string): boolean {
  const upper = word.toLocaleUpperCase('pt-BR');
  return word.length === 2 && BR_UF_CODES.has(upper);
}

function fixEmbeddedAllCapsTokens(text: string): string {
  return text.replace(/\b([\p{L}\p{M}]+)\b/gu, (word) => {
    if (!isAllUppercaseLetters(word)) return word;
    if (isBrazilianUfToken(word)) return word.toLocaleUpperCase('pt-BR');
    const acronym = acronymForToken(word);
    if (acronym) return acronym;
    if (word.length <= 1) return word;
    return formatAllCapsToTitleCase(word);
  });
}

function normalizeLocationWhitespace(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

const CITY_UF_CHUNK_RE = /^(.+?)\s*[-–]\s*([A-Za-z]{2})$/u;
const CITY_COMMA_UF_CHUNK_RE = /^(.+?)\s*,\s*([A-Za-z]{2})$/u;

/** Ex.: «salvador - BA» → «Salvador - BA» (UF em maiúsculas). */
export function formatBrazilianCityWithUf(raw: string): string {
  const core = normalizeLocationWhitespace(raw);
  if (!core) return '';

  const dash = core.match(CITY_UF_CHUNK_RE);
  if (dash) {
    const uf = dash[2]!.toLocaleUpperCase('pt-BR');
    if (isBrazilianUfToken(uf)) {
      const city = formatAllCapsToTitleCase(dash[1]!.trim().toLocaleLowerCase('pt-BR'));
      return `${city} - ${uf}`;
    }
  }

  const comma = core.match(CITY_COMMA_UF_CHUNK_RE);
  if (comma) {
    const uf = comma[2]!.toLocaleUpperCase('pt-BR');
    if (isBrazilianUfToken(uf)) {
      const city = formatAllCapsToTitleCase(comma[1]!.trim().toLocaleLowerCase('pt-BR'));
      return `${city}, ${uf}`;
    }
  }

  if (shouldNormalizeToReadableCase(core)) {
    return formatAllCapsToTitleCase(core);
  }
  const lettersOnly = core.replace(/[^\p{L}]/gu, '');
  if (lettersOnly.length > 0 && lettersOnly === lettersOnly.toLocaleLowerCase('pt-BR')) {
    return formatAllCapsToTitleCase(core);
  }
  return fixEmbeddedAllCapsTokens(core);
}

/** Nome do local — trata trechos unidos por `+`, `/` ou travessão como no título. */
export function formatEventVenueName(raw: string): string {
  const pieces = raw.split(VENUE_MAJOR_SEGMENT_SPLIT);
  const joined = pieces
    .map((piece) => {
      if (/^\s*(?:\+|\/|\||[–—|-])\s*$/u.test(piece)) return piece;
      return normalizeCapsHeavyFragment(piece);
    })
    .join('');
  return fixEmbeddedAllCapsTokens(joined);
}

/** Endereço postal — corrige palavras soltas em CAPS (ex. bairro) e preserva UF/CEP. */
export function formatEventAddress(raw: string): string {
  const parts = raw.split(/(\s*,\s*)/);
  const out: string[] = [];

  for (const part of parts) {
    if (/^\s*,\s*$/.test(part)) {
      out.push(part);
      continue;
    }
    const core = part.trim();
    if (!core) {
      out.push(part);
      continue;
    }
    if (ADDRESS_CEP_TOKEN_RE.test(core.replace(/\s/g, ''))) {
      out.push(part);
      continue;
    }
    if (isBrazilianUfToken(core)) {
      out.push(part.replace(core, core.toLocaleUpperCase('pt-BR')));
      continue;
    }

    if (CITY_UF_CHUNK_RE.test(core) || CITY_COMMA_UF_CHUNK_RE.test(core)) {
      out.push(part.replace(core, formatBrazilianCityWithUf(core)));
      continue;
    }

    let normalized = core;
    if (shouldNormalizeToReadableCase(core)) {
      normalized = formatAllCapsToTitleCase(core);
    } else {
      normalized = fixEmbeddedAllCapsTokens(core);
    }
    normalized = fixEmbeddedAllCapsTokens(normalized);
    out.push(part.replace(core, normalized));
  }

  return out.join('');
}

export function sanitizeEventVenueName(raw: string): string {
  let text = stripEmojis(raw ?? '');
  text = normalizeLocationWhitespace(text);
  if (!text) return '';
  return formatEventVenueName(text);
}

export function sanitizeEventAddress(raw: string): string {
  let text = stripEmojis(raw ?? '');
  text = normalizeLocationWhitespace(text);
  if (!text) return '';
  return formatEventAddress(text);
}

export function sanitizeEventNeighborhood(raw: string): string {
  let text = stripEmojis(raw ?? '');
  text = normalizeLocationWhitespace(text);
  if (!text) return '';
  if (shouldNormalizeToReadableCase(text)) {
    return formatAllCapsToTitleCase(text);
  }
  return fixEmbeddedAllCapsTokens(text);
}

/** Remove emojis e pictogramas — título escaneável no app. */
export function stripEmojis(text: string): string {
  return text
    .replace(/\p{Extended_Pictographic}+/gu, '')
    .replace(/\uFE0F|\u200D/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripRedundantScheduleFromTitle(title: string): string {
  let t = title.trim();
  for (const re of TITLE_SCHEDULE_SUFFIX_RES) {
    t = t.replace(re, '').trim();
  }
  return t;
}

function stripDateTimePhrases(text: string): string {
  let out = text;
  out = out.replace(new RegExp(`\\b${WEEKDAY_PT_FRAGMENT}(?:\\s+dia)?\\b`, 'giu'), ' ');
  out = out.replace(
    new RegExp(`\\b\\d{1,2}\\s+de\\s+(?:${MONTH_PT_FRAGMENT})\\b`, 'giu'),
    ' ',
  );
  out = out.replace(/\b\d{1,2}[/.-]\d{1,2}(?:[/.-]\d{2,4})?\b/giu, ' ');
  out = out.replace(
    /\b(?:às?|as|a partir das?|in[ií]cio|abre|portas)\s*\d{1,2}(?::\d{2})?\s*h?\b/giu,
    ' ',
  );
  out = out.replace(/\b\d{1,2}:\d{2}\s*h?\b/giu, ' ');
  out = out.replace(/\b(?:hoje|amanh[aã])\b/giu, ' ');
  return out;
}

function stripPromoNoise(text: string): string {
  let out = text;
  for (const re of PROMO_NOISE_PATTERNS) {
    out = out.replace(re, ' ');
  }
  out = out.replace(/[!‼️]{2,}/gu, '!');
  return out;
}

function normalizeDescriptionWhitespace(text: string): string {
  return text
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.;:!?])/g, '$1')
    .trim();
}

export function sanitizeEventDescription(raw: string, displayTitle: string): string {
  let text = (raw ?? '').trim();
  if (!text) return '';

  text = stripEmojis(text);
  text = text.replace(/^artistas:\s*/i, '');
  text = stripPromoNoise(text);
  text = stripDateTimePhrases(text);
  text = normalizeDescriptionWhitespace(text);

  const titleNorm = displayTitle.trim();
  if (titleNorm.length >= 4) {
    const textLower = text.toLowerCase();
    const titleLower = titleNorm.toLowerCase();
    if (textLower.startsWith(titleLower)) {
      text = text.slice(titleNorm.length).replace(/^[\s·•\-–—:|/]+/, '').trim();
    }
  }

  if (shouldNormalizeToReadableCase(text)) {
    text = formatAllCapsToSentenceCase(text);
  }

  text = normalizeDescriptionWhitespace(text);
  if (text.length > 600) text = `${text.slice(0, 597).trim()}…`;
  return text;
}

export function sanitizeEventTitle(raw: string): string {
  const detached = detachGluedMetadataFromRawTitle(raw ?? '');
  let title = stripEmojis(detached.headline || raw);
  try {
    title = stripGluedSuffixFromEventTitle(title);
  } catch {
    /* mantém título se o peel falhar */
  }
  title = title.replace(/#[\w\u00C0-\u024F]+/g, '');
  title = stripRedundantScheduleFromTitle(title);
  title = title.replace(/\s+/g, ' ').trim();
  title = title.replace(/^[\s·•\-–—|/]+/, '').replace(/[\s·•\-–—|/]+$/, '');
  if (title.length > 120) title = `${title.slice(0, 117).trim()}…`;
  title = formatEventTitle(title);
  return title.length >= 2 ? title : 'Evento (revisar)';
}

export function formatEventDisplayCopy(input: {
  title: string;
  description?: string | null;
}): { title: string; description: string } {
  const title = sanitizeEventTitle(input.title);
  const description = sanitizeEventDescription(input.description ?? '', title);
  return { title, description };
}