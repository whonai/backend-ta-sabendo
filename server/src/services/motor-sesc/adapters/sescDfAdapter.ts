import { formatEventTitle } from '../formatEventTitle';
import { detectSescIsFree } from '../sescIsFree';
import { parseHmFromText, stripHtmlToText } from '../sescDateParse';
import { isSescEventInCollectRange, sescCollectWindow } from '../sescIngestWindow';
import { sescFetchJson } from '../sescHttp';
import type { SescNormalizedEvent, SescRegionalAdapter } from '../types';

const UF_DF = 'DF';
const SESC_DF_SITE = 'https://www.sescdf.com.br';
const SESC_DF_CULTURAL_API = `${SESC_DF_SITE}/o/sesc-portal-cultural-headless/v1.0/events`;
const SESC_DF_SPORTS_API = `${SESC_DF_SITE}/o/sesc-portal-events/v1.0/event`;
const SESC_DF_PUBLISHED_STATUS = 2;

type DfImage = { contentUrl?: string | null };
type DfEventLocal = { localName?: string | null; name?: string | null };
type DfEventRow = {
  uuid?: string;
  eventId?: number;
  eventName?: string;
  eventStartDate?: string;
  eventEndDate?: string;
  eventDescription?: string;
  eventImage?: DfImage | null;
  eventLocal?: DfEventLocal | null;
  local?: { localName?: string | null; name?: string | null } | string | null;
  localName?: string | null;
  eventCategory?: string | null;
};

type DfPaged<T> = {
  items?: T[];
  lastPage?: number;
  page?: number;
  totalCount?: number;
};

const DF_UNIT_CITY_RULES: Array<{ pattern: RegExp; city: string; venue?: string }> = [
  { pattern: /gama/i, city: 'Gama', venue: 'Teatro do Sesc Gama' },
  { pattern: /ceilândia|ceilandia/i, city: 'Ceilândia' },
  { pattern: /taguatinga/i, city: 'Taguatinga' },
  { pattern: /guará|guara/i, city: 'Guará' },
  { pattern: /asa norte|asanorte|504 sul|913 sul|sul/i, city: 'Brasília' },
  { pattern: /sesc|brasília|brasilia/i, city: 'Brasília' },
];

function utcMidnightIso(date: Date): string {
  return new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate())).toISOString();
}

function buildDfApiUrl(base: string, page: number, pageSize: number, from: Date): string {
  const qs = new URLSearchParams({
    page: String(page),
    pageSize: String(pageSize),
    sort: 'eventStartDate:asc',
    filter: `status eq ${SESC_DF_PUBLISHED_STATUS} and eventStartDate ge ${utcMidnightIso(from)}`,
  });
  return `${base}?${qs.toString()}`;
}

function absoluteDfAsset(path: string): string {
  const trimmed = path.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('http')) return trimmed;
  return `${SESC_DF_SITE}${trimmed.startsWith('/') ? trimmed : `/${trimmed}`}`;
}

function resolveDfVenue(row: DfEventRow, text: string): { venueName: string; cityName: string } {
  const localObj =
    row.local != null && typeof row.local !== 'string' ? row.local : null;
  const localCandidates = [
    row.eventLocal?.localName,
    row.eventLocal?.name,
    typeof row.local === 'string' ? row.local : null,
    localObj?.localName,
    localObj?.name,
    row.localName,
  ]
    .map((value) => String(value || '').trim())
    .filter(Boolean);

  const fromText = text.match(/local:\s*([^<\n]+)/i)?.[1]?.trim() || '';
  const venueBlob = localCandidates[0] || fromText;
  const venueName = venueBlob
    ? formatEventTitle(venueBlob.replace(/\s+/g, ' '))
    : 'Unidade Sesc DF';

  for (const rule of DF_UNIT_CITY_RULES) {
    if (rule.pattern.test(`${venueName} ${text}`)) {
      return {
        venueName: rule.venue || venueName,
        cityName: rule.city,
      };
    }
  }
  return { venueName, cityName: 'Brasília' };
}

function parseDfStartDate(raw: string): { date: Date; timeTbd: boolean } | null {
  const iso = new Date(raw);
  if (Number.isNaN(iso.getTime())) return null;
  const hm = parseHmFromText(raw);
  return { date: iso, timeTbd: !hm };
}

function mapDfRow(row: DfEventRow, kind: 'cultural' | 'sports'): SescNormalizedEvent | null {
  const title = formatEventTitle(String(row.eventName || '').trim());
  const startRaw = String(row.eventStartDate || '').trim();
  if (!title || !startRaw) return null;

  const html = String(row.eventDescription || '');
  const text = stripHtmlToText(html);
  const schedule = parseDfStartDate(startRaw);
  if (!schedule || Number.isNaN(schedule.date.getTime())) return null;

  const { venueName, cityName } = resolveDfVenue(row, text);
  const imageUrl = absoluteDfAsset(String(row.eventImage?.contentUrl || ''));
  const externalKey = row.uuid || String(row.eventId || title);
  const isFree =
    text.toLowerCase().includes('gratuit') || detectSescIsFree('', `${title} ${text}`);

  return {
    externalId: `${UF_DF}:${externalKey}`,
    title,
    description: text.slice(0, 4_000) || title,
    date: schedule.date,
    timeTbd: schedule.timeTbd,
    venueName,
    cityName,
    uf: UF_DF,
    address: `${venueName}, ${cityName} - ${UF_DF}`,
    isFree,
    priceText: isFree ? 'Gratuito' : '',
    imageUrl,
    sourceUrl: row.uuid
      ? `${SESC_DF_SITE}/eventos#/evento/${encodeURIComponent(row.uuid)}`
      : `${SESC_DF_SITE}/eventos`,
    categoryHints: [kind === 'sports' ? 'Esporte' : 'Cultura', row.eventCategory || ''].filter(
      Boolean
    ),
  };
}

async function fetchDfPaged(base: string, windowFrom: Date): Promise<DfEventRow[]> {
  const out: DfEventRow[] = [];
  for (let page = 1; page <= 6; page += 1) {
    const payload = await sescFetchJson<DfPaged<DfEventRow>>(
      buildDfApiUrl(base, page, 40, windowFrom)
    );
    const items = payload.items ?? [];
    out.push(...items);
    const lastPage = payload.lastPage ?? page;
    if (page >= lastPage || items.length === 0) break;
  }
  return out;
}

export const sescDfAdapter: SescRegionalAdapter = {
  uf: UF_DF,
  label: 'Sesc Distrito Federal',
  async collectEvents(): Promise<SescNormalizedEvent[]> {
    const window = sescCollectWindow();
    const [culturalRows, sportsRows] = await Promise.all([
      fetchDfPaged(SESC_DF_CULTURAL_API, window.from),
      fetchDfPaged(SESC_DF_SPORTS_API, window.from),
    ]);

    const out: SescNormalizedEvent[] = [];
    const seen = new Set<string>();

    for (const [kind, rows] of [
      ['cultural', culturalRows],
      ['sports', sportsRows],
    ] as const) {
      for (const row of rows) {
        const mapped = mapDfRow(row, kind);
        if (!mapped) continue;
        if (!isSescEventInCollectRange(mapped.date, window)) continue;
        if (seen.has(mapped.externalId)) continue;
        seen.add(mapped.externalId);
        out.push(mapped);
      }
    }

    return out;
  },
};