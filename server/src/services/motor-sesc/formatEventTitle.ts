const PT_TITLE_STOPWORDS = new Set([
  'a',
  'ao',
  'aos',
  'as',
  'com',
  'da',
  'das',
  'de',
  'do',
  'dos',
  'e',
  'em',
  'na',
  'nas',
  'no',
  'nos',
  'o',
  'os',
  'para',
  'por',
  'sem',
  'um',
  'uma',
]);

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

function capitalizeToken(token: string, index: number): string {
  if (!token) return token;
  const lower = token.toLocaleLowerCase('pt-BR');
  if (index > 0 && PT_TITLE_STOPWORDS.has(lower)) return lower;
  return lower.charAt(0).toLocaleUpperCase('pt-BR') + lower.slice(1);
}

/** Normaliza título de evento cultural (preserva siglas já em caixa alta). */
export function formatEventTitle(raw: string): string {
  const collapsed = raw.replace(/\s+/g, ' ').trim();
  if (!collapsed) return '';

  const { lower, upper } = letterCaseCounts(collapsed);
  const total = lower + upper;
  const allUpper = total > 0 && lower === 0;
  const mostlyUpper = total > 0 && upper / total >= 0.85;
  const looksMixed = total > 0 && lower > 0 && upper > 0 && !mostlyUpper;
  if (looksMixed) {
    return collapsed;
  }
  if (!(allUpper || mostlyUpper)) {
    return collapsed;
  }

  return collapsed
    .split(' ')
    .map((part, index) => capitalizeToken(part, index))
    .join(' ');
}