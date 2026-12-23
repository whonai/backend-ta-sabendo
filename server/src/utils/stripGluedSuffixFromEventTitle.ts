/** Remove sufixos colados no fim do título (Shotgun/HTML: bairro, data e ano sem separador). */

const WEEKDAY_PT_FRAGMENT =
  '(?:segunda|ter[cç]a|quarta|quinta|sexta|s[aá]bado|domingo)(?:-feira)?';

const MONTH_PT_FRAGMENT =
  'janeiro|fevereiro|mar[cç]o|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro';

const MONTH_ABBR_PT_FRAGMENT =
  'jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez';

const TRAILING_TITLE_DATE_SUFFIX_RES: RegExp[] = [
  new RegExp(
    `\\s*[-–—|]\\s*(?:${WEEKDAY_PT_FRAGMENT}\\s+)?\\d{1,2}\\s+de\\s+(?:${MONTH_PT_FRAGMENT})\\.?\\s+de\\s+\\d{4}\\s*$`,
    'iu',
  ),
  new RegExp(
    `\\d{1,2}\\s+de\\s+(?:${MONTH_PT_FRAGMENT})\\.?\\s+de\\s+\\d{4}\\s*$`,
    'iu',
  ),
  new RegExp(
    `\\s*[-–—|]\\s*(?:${WEEKDAY_PT_FRAGMENT}\\s+)?\\d{1,2}\\s+(?:de\\s+)?(?:${MONTH_PT_FRAGMENT}|${MONTH_ABBR_PT_FRAGMENT})\\.?(?:\\s+de\\s+\\d{4})?\\s*$`,
    'iu',
  ),
  new RegExp(
    `\\d{1,2}\\s+(?:de\\s+)?(?:${MONTH_PT_FRAGMENT}|${MONTH_ABBR_PT_FRAGMENT})\\.?(?:\\s+de\\s+\\d{4}|\\s+\\d{4})?\\s*$`,
    'iu',
  ),
  /\s*[-–—|]\s*\d{1,2}[/.-]\d{1,2}(?:[/.-]\d{2,4})?\s*$/iu,
  /\d{1,2}[/.-]\d{1,2}(?:[/.-]\d{2,4})?\s*$/iu,
];

const MIN_VENUE_REPEAT_SUFFIX_LEN = 4;
const MAX_VENUE_REPEAT_SUFFIX_LEN = 56;
const MAX_VENUE_REPEAT_PEEL_ATTEMPTS = 4;

function stripTrailingDateSuffixes(title: string): string {
  let t = title.trim();
  let changed = true;
  while (changed && t.length > 0) {
    changed = false;
    for (const re of TRAILING_TITLE_DATE_SUFFIX_RES) {
      const next = t.replace(re, '').trim();
      if (next !== t) {
        t = next;
        changed = true;
        break;
      }
    }
  }
  return t;
}

/** Remove trecho final repetido grudado (ex.: «…Quinta» + «Bom Fim» colado após o nome). */
function stripGluedRepeatedVenueSuffix(title: string): string {
  let t = title.trim();

  for (let attempt = 0; attempt < MAX_VENUE_REPEAT_PEEL_ATTEMPTS; attempt++) {
    let peeled = false;
    const maxLen = Math.min(MAX_VENUE_REPEAT_SUFFIX_LEN, t.length - MIN_VENUE_REPEAT_SUFFIX_LEN);
    for (let len = maxLen; len >= MIN_VENUE_REPEAT_SUFFIX_LEN; len--) {
      const suffix = t.slice(-len);
      const prefix = t.slice(0, -len);
      if (!suffix || prefix.length < MIN_VENUE_REPEAT_SUFFIX_LEN) continue;
      if (/\s$/.test(prefix)) continue;

      const suffixNorm = suffix.toLocaleLowerCase('pt-BR').trim();
      if (suffixNorm.length < MIN_VENUE_REPEAT_SUFFIX_LEN) continue;

      const prefixLower = prefix.toLocaleLowerCase('pt-BR');
      const matchIndex = prefixLower.indexOf(suffixNorm);
      if (matchIndex === -1) continue;
      if (matchIndex > 48) continue;

      t = prefix.trimEnd();
      peeled = true;
      break;
    }
    if (!peeled) break;
  }

  return t.trim();
}

export function stripGluedSuffixFromEventTitle(raw: string): string {
  let t = String(raw ?? '').replace(/\s+/g, ' ').trim();
  if (!t) return '';

  t = stripTrailingDateSuffixes(t);
  t = stripGluedRepeatedVenueSuffix(t);

  return t.replace(/\s+/g, ' ').trim();
}