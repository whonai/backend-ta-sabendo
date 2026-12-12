import {
  addDaysToYmd,
  dayDiffYmd,
  formatYmdInBahia,
  isValidYmd,
} from '../../utils/eventSchedule';
const DAY_MONTH_RE = /^(\d{1,2})\/(\d{1,2})$/;

function padYmd(year: number, month: number, day: number): string {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** Próxima ocorrência de DD/MM em ou após a data de referência (America/Bahia). */
export function resolveDayMonthToYmd(dayMonth: string, referenceYmd: string): string {
  const trimmed = dayMonth.trim();
  const match = trimmed.match(DAY_MONTH_RE);
  if (!match || !isValidYmd(referenceYmd)) {
    return '';
  }
  const day = Number(match[1]);
  const month = Number(match[2]);
  const refYear = Number(referenceYmd.slice(0, 4));

  const refMonth = Number(referenceYmd.slice(5, 7));

  for (let yearOffset = 0; yearOffset <= 1; yearOffset += 1) {
    const year = refYear + yearOffset;
    const candidate = padYmd(year, month, day);
    if (!isValidYmd(candidate)) {
      continue;
    }
    if (dayDiffYmd(referenceYmd, candidate) >= 0) {
      return candidate;
    }
    // Mesmo mês: mantém o ano corrente mesmo se o dia já passou (revisão / inPast), evita pular p/ ano seguinte.
    if (yearOffset === 0 && month === refMonth) {
      return candidate;
    }
  }

  const fallback = padYmd(refYear + 1, month, day);
  return isValidYmd(fallback) ? fallback : '';
}
const DAY_OF_MONTH_RE = /^(\d{1,2})\s+de\s+([a-zà-ú]+)/i;

const WEEKDAY_TO_INDEX: Record<string, number> = {
  domingo: 0,
  dom: 0,
  '2ª': 1,
  '2a': 1,
  segunda: 1,
  seg: 1,
  '3ª': 2,
  '3a': 2,
  terca: 2,
  terça: 2,
  ter: 2,
  '4ª': 3,
  '4a': 3,
  quarta: 3,
  qua: 3,
  '5ª': 4,
  '5a': 4,
  quinta: 4,
  qui: 4,
  '6ª': 5,
  '6a': 5,
  sexta: 5,
  sex: 5,
  sabado: 6,
  sábado: 6,
  sab: 6,
};

const MONTH_NAME_TO_NUMBER: Record<string, number> = {
  janeiro: 1,
  jan: 1,
  fevereiro: 2,
  fev: 2,
  marco: 3,
  março: 3,
  mar: 3,
  abril: 4,
  abr: 4,
  maio: 5,
  mai: 5,
  junho: 6,
  jun: 6,
  julho: 7,
  jul: 7,
  agosto: 8,
  ago: 8,
  setembro: 9,
  set: 9,
  outubro: 10,
  out: 10,
  novembro: 11,
  nov: 11,
  dezembro: 12,
  dez: 12,
};

export type FlyerDateResolveInput = {
  dataDiaMes?: string | null;
  diaSemana?: string | null;
  proximaSemana?: boolean | null;
};

export type FlyerDateResolveResult = {
  ymd: string;
  /** Data inferida (dia da semana / texto), não DD/MM explícito no flyer. */
  inferred: boolean;
  /** Antes de hoje em America/Bahia — exige revisão, não auto-publicar. */
  inPast: boolean;
};

function normalizeToken(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/\s+/g, ' ');
}

function weekdayIndexFromYmd(ymd: string): number {
  return new Date(`${ymd}T12:00:00-03:00`).getDay();
}

function stripSchedulingNoise(raw: string): string {
  return normalizeToken(raw)
    .replace(/^proxima\s+semana\s*/i, '')
    .replace(/^proximo\s+/i, '')
    .replace(/\bfeira\b/g, '')
    .trim();
}

export function parseWeekdayToken(raw: string): number | null {
  const token = stripSchedulingNoise(raw);
  if (!token) return null;
  if (WEEKDAY_TO_INDEX[token] != null) {
    return WEEKDAY_TO_INDEX[token]!;
  }
  const firstWord = token.split(/\s+/)[0] ?? '';
  if (firstWord && WEEKDAY_TO_INDEX[firstWord] != null) {
    return WEEKDAY_TO_INDEX[firstWord]!;
  }
  return null;
}

function detectProximaSemanaHint(...parts: string[]): boolean {
  const haystack = parts.map((p) => normalizeToken(p)).join(' ');
  if (!haystack) return false;
  if (/proxima\s+semana/.test(haystack)) return true;
  if (/proximo\s+(domingo|segunda|terca|terça|quarta|quinta|sexta|sabado|sábado)\b/.test(haystack)) {
    return true;
  }
  return false;
}

/** Resolve "hoje", "amanhã", "essa sexta" etc. em YYYY-MM-DD a partir da referência. */
export function resolveRelativeDatePhrase(raw: string, referenceYmd: string): string {
  if (!isValidYmd(referenceYmd)) return '';
  const token = normalizeToken(raw).replace(/^nesta?\s+/, '').replace(/^essa?\s+/, '');
  if (!token) return '';

  if (/^hoje\b/.test(token)) return referenceYmd;
  if (/^amanha\b/.test(token)) return addDaysToYmd(referenceYmd, 1);
  if (/^depois de amanha\b/.test(token)) return addDaysToYmd(referenceYmd, 2);

  const wd = parseWeekdayToken(token);
  if (wd != null) {
    const nextWeek = detectProximaSemanaHint(raw);
    return resolveWeekdayToYmd(wd, referenceYmd, nextWeek);
  }
  return '';
}

function parseDayOfMonthText(text: string, referenceYmd: string): string {
  const match = text.trim().match(DAY_OF_MONTH_RE);
  if (!match) return '';
  const day = Number(match[1]);
  const monthName = normalizeToken(match[2]!);
  const month = MONTH_NAME_TO_NUMBER[monthName];
  if (!month || day < 1 || day > 31) return '';
  return resolveDayMonthToYmd(`${day}/${month}`, referenceYmd);
}

/** Próxima ocorrência do dia da semana a partir da data de referência (Bahia). */
export function resolveWeekdayToYmd(
  targetWeekday: number,
  referenceYmd: string,
  nextCalendarWeek: boolean
): string {
  if (!isValidYmd(referenceYmd)) return '';
  const refWd = weekdayIndexFromYmd(referenceYmd);
  let diff = (targetWeekday - refWd + 7) % 7;
  let ymd = addDaysToYmd(referenceYmd, diff);
  if (nextCalendarWeek) {
    ymd = addDaysToYmd(ymd, 7);
  }
  return ymd;
}

export function resolveFlyerEventDate(
  input: FlyerDateResolveInput,
  referenceYmd?: string
): FlyerDateResolveResult {
  const ref = isValidYmd(referenceYmd ?? '') ? referenceYmd! : formatYmdInBahia(new Date());
  const dataDiaMes = String(input.dataDiaMes ?? '').trim();
  const diaSemana = String(input.diaSemana ?? '').trim();
  const proximaSemana =
    Boolean(input.proximaSemana) ||
    detectProximaSemanaHint(dataDiaMes, diaSemana);

  let ymd = '';
  let inferred = false;

  if (dataDiaMes && isValidYmd(dataDiaMes)) {
    ymd = dataDiaMes;
  } else if (dataDiaMes && DAY_MONTH_RE.test(dataDiaMes)) {
    ymd = resolveDayMonthToYmd(dataDiaMes, ref);
  } else if (dataDiaMes) {
    const fromRelative = resolveRelativeDatePhrase(dataDiaMes, ref);
    if (fromRelative) {
      ymd = fromRelative;
      inferred = true;
    } else {
      const fromText = parseDayOfMonthText(dataDiaMes, ref);
      if (fromText) {
        ymd = fromText;
      } else {
        const wd = parseWeekdayToken(dataDiaMes);
        if (wd != null) {
          ymd = resolveWeekdayToYmd(wd, ref, proximaSemana);
          inferred = true;
        }
      }
    }
  }

  if (!ymd && diaSemana) {
    const wd = parseWeekdayToken(diaSemana);
    if (wd != null) {
      ymd = resolveWeekdayToYmd(wd, ref, proximaSemana);
      inferred = true;
    }
  }

  const inPast = isValidYmd(ymd) && dayDiffYmd(ref, ymd) < 0;

  return { ymd, inferred, inPast };
}