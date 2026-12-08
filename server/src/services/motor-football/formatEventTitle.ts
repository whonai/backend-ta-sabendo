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

function shouldNormalizeTeamName(text: string): boolean {
  const { lower, upper } = letterCaseCounts(text);
  const total = lower + upper;
  if (total < 2) return false;
  return lower === 0 || upper === 0;
}

function isClubAcronymToken(letters: string): boolean {
  const lower = letters.toLocaleLowerCase('pt-BR');
  if (lower.length < 2 || lower.length > 4) return false;
  if (!/^[a-z0-9]+$/i.test(letters)) return false;
  if (PT_TITLE_STOPWORDS.has(lower)) return false;
  return true;
}

function capitalizeWord(letters: string, phraseStart: boolean): string {
  if (!letters) return letters;
  const lower = letters.toLocaleLowerCase('pt-BR');
  const uniformUpper =
    letters === letters.toUpperCase() && letters !== letters.toLowerCase();
  const keepShortAcronym =
    letters.length >= 2 &&
    letters.length <= 4 &&
    /^[\p{L}0-9]+$/u.test(letters) &&
    (uniformUpper || isClubAcronymToken(letters));
  if (keepShortAcronym) return letters.toUpperCase();

  if (!phraseStart && PT_TITLE_STOPWORDS.has(lower)) return lower;

  const first = lower.charAt(0).toLocaleUpperCase('pt-BR');
  return first + lower.slice(1);
}

function formatTeamToken(raw: string, phraseStart: boolean): string {
  const trimmed = raw.trim();
  if (!trimmed) return trimmed;
  if (!shouldNormalizeTeamName(trimmed)) return trimmed;

  return trimmed
    .split(/(\s+)/)
    .map((part, index) => {
      if (/^\s+$/.test(part)) return part;
      return part
        .split('-')
        .map((hyphenPart, hi) => capitalizeWord(hyphenPart, phraseStart && index === 0 && hi === 0))
        .join('-');
    })
    .join('');
}

/** Título de partida — preserva siglas (EC, FC, BA, CRB, etc.). */
export function formatEventTitle(homeTeam: string, awayTeam: string): string {
  const home = formatTeamToken(homeTeam.trim(), true);
  const away = formatTeamToken(awayTeam.trim(), true);
  if (!home && !away) return 'Jogo de futebol';
  if (!home) return away;
  if (!away) return home;
  return `${home} x ${away}`;
}