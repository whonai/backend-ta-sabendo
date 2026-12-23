import { normalizeSymplaMatchText } from './symplaTextNormalize.js';

/** Fuso padrão para datas em prose quando não há offset ISO (páginas Sympla BR). */
const DEFAULT_BRAZIL_OFFSET = '-03:00';

const PORTUGUESE_MONTH: Record<string, number> = {
  janeiro: 1,
  fevereiro: 2,
  marco: 3,
  abril: 4,
  maio: 5,
  junho: 6,
  julho: 7,
  agosto: 8,
  setembro: 9,
  outubro: 10,
  novembro: 11,
  dezembro: 12,
};

function monthNameToNumber(raw: string): number | null {
  const key = normalizeSymplaMatchText(raw).replace(/\./g, '');
  const fromMap = PORTUGUESE_MONTH[key];
  if (fromMap) return fromMap;
  const short = key.slice(0, 3);
  return PORTUGUESE_MONTH[short] ?? null;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function symplaProseDateTimeToIso(
  day: number,
  monthName: string,
  year: number,
  hour: number,
  minute = 0
): string | null {
  if (!Number.isFinite(day) || !Number.isFinite(year) || !Number.isFinite(hour)) return null;
  const month = monthNameToNumber(monthName);
  if (month == null || day < 1 || day > 31 || hour < 0 || hour > 23 || minute < 0 || minute > 59) {
    return null;
  }
  const isoLocal = `${year}-${pad2(month)}-${pad2(day)}T${pad2(hour)}:${pad2(minute)}:00${DEFAULT_BRAZIL_OFFSET}`;
  const d = new Date(isoLocal);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}

const PROSE_RANGE_RE =
  /\bde\s+(\d{1,2})\s+de\s+([a-záàâãéêíóôõúç]+)\s+de\s+(\d{4}),?\s*às\s*(\d{1,2})(?:h|:)?(\d{2})?\b[^;]*;\s*até\s+(\d{1,2})\s+de\s+([a-záàâãéêíóôõúç]+)\s+de\s+(\d{4}),?\s*às\s*(\d{1,2})(?:h|:)?(\d{2})?\b/i;

const PROSE_SINGLE_RE =
  /\bde\s+(\d{1,2})\s+de\s+([a-záàâãéêíóôõúç]+)\s+de\s+(\d{4}),?\s*às\s*(\d{1,2})(?:h|:)?(\d{2})?\b/i;

export type SymplaProseDateRange = {
  start_date: string;
  end_date: string | null;
};

export function parseSymplaPortugueseProseDateRange(text: string): SymplaProseDateRange | null {
  const slice = text.slice(0, 12_000);
  const range = slice.match(PROSE_RANGE_RE);
  if (range) {
    const start = symplaProseDateTimeToIso(
      Number(range[1]),
      range[2]!,
      Number(range[3]),
      Number(range[4]),
      range[5] ? Number(range[5]) : 0
    );
    const end = symplaProseDateTimeToIso(
      Number(range[6]),
      range[7]!,
      Number(range[8]),
      Number(range[9]),
      range[10] ? Number(range[10]) : 0
    );
    if (start) return { start_date: start, end_date: end };
    return null;
  }

  const single = slice.match(PROSE_SINGLE_RE);
  if (!single) return null;
  const start = symplaProseDateTimeToIso(
    Number(single[1]),
    single[2]!,
    Number(single[3]),
    Number(single[4]),
    single[5] ? Number(single[5]) : 0
  );
  if (!start) return null;
  return { start_date: start, end_date: null };
}

const PRESENCIAL_LINE_RE =
  /evento\s+presencial\s+em\s+(.+?),\s*([^,\n]+?)\s*-\s*([A-Z]{2})\b/i;

export type SymplaPresencialLocation = {
  venue_name: string;
  city_name: string;
  state_code: string;
  address: string;
};

export function parseSymplaPresencialLocationLine(text: string): SymplaPresencialLocation | null {
  const m = text.match(PRESENCIAL_LINE_RE);
  if (!m) return null;
  const venue_name = m[1]!.replace(/\s+/g, ' ').trim();
  const city_name = m[2]!.replace(/\s+/g, ' ').trim();
  const state_code = m[3]!.trim().toUpperCase();
  if (venue_name.length < 2 || city_name.length < 2 || !/^[A-Z]{2}$/.test(state_code)) return null;
  const address = `${venue_name}, ${city_name} - ${state_code}`;
  return { venue_name, city_name, state_code, address };
}

const CITY_STATE_TAIL_RE = /([^,\n]+?),\s*([A-Z]{2})\s*$/;

/** Complementa endereço com rua do bloco “Local” (quando separado da linha presencial). */
export function mergeSymplaLocalStreetWithCity(
  streetLine: string | null,
  cityName: string,
  stateCode: string
): string | null {
  const street = streetLine?.replace(/\s+/g, ' ').trim();
  if (!street || street.length < 4) return null;
  const city = cityName.trim();
  const uf = stateCode.trim().toUpperCase();
  if (!city || !/^[A-Z]{2}$/.test(uf)) return null;
  if (normalizeSymplaMatchText(street).includes(normalizeSymplaMatchText(city))) {
    return street.includes(' - ') ? street : `${street}, ${city} - ${uf}`;
  }
  return `${street}, ${city} - ${uf}`;
}

export function extractCityStateFromLine(text: string): { city_name: string; state_code: string } | null {
  const line = text.replace(/\s+/g, ' ').trim();
  const m = line.match(CITY_STATE_TAIL_RE);
  if (!m) return null;
  const city_name = m[1]!.trim();
  const state_code = m[2]!.trim().toUpperCase();
  if (city_name.length < 2 || !/^[A-Z]{2}$/.test(state_code)) return null;
  return { city_name, state_code };
}