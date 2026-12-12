import * as cheerio from 'cheerio';
import { formatYmdInBahia } from '../../utils/eventSchedule';
import type { ApiFootballFixtureResponseItem } from './apiFootballTypes';
import {
  API_FOOTBALL_HTTP_MAX_ATTEMPTS,
  API_FOOTBALL_RETRY_BASE_DELAY_MS,
  FOOTBALL_FBF_INTER_GAME_DELAY_MS,
  apiFootballHttpAbortSignal,
  isApiFootballRetryableHttpStatus,
  isApiFootballTransientFetchError,
} from './apiFootballHttpPolicy';
import { sleepMs } from './apiFootballSleep';

const FBF_BASE = 'https://www.fbf.org.br';
const FBF_HOME_PATHS = ['/', '/home'] as const;

export type ParsedFbfGameDetail = {
  fbfGameId: number;
  homeTeam: string;
  awayTeam: string;
  venueName: string;
  dateYmd: string;
  timeHm: string;
  /** Texto do card na home da FBF (ex.: "Baianão Feminino 2026 - Sub-20"). */
  homeCompetitionLabel?: string;
};

function parseBrazilianDateToYmd(raw: string): string | null {
  const match = raw.match(/(\d{2})\/(\d{2})\/(\d{4})/);
  if (!match) return null;
  const [, dd, mm, yyyy] = match;
  return `${yyyy}-${mm}-${dd}`;
}

/** Nomes de estádio/cidade a partir do texto da FBF (Campeonato Baiano). */
export function normalizeFbfBaianoVenue(venueName: string): {
  stadiumName: string;
  venueCity: string;
} {
  const raw = venueName.trim();
  const folded = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

  if (folded.includes('itapetinga')) {
    return {
      stadiumName: 'Estádio Municipal de Itapetinga',
      venueCity: 'Itapetinga',
    };
  }
  if (folded.includes('galdino') || folded.includes('vila canaria') || folded.includes('canaria')) {
    return {
      stadiumName: 'Estádio Municipal Galdino Leite Filho',
      venueCity: 'Feira de Santana',
    };
  }
  if (folded.includes('academia do leao') || folded.includes('academia do leão')) {
    return {
      stadiumName: 'Academia do Leão',
      venueCity: 'Salvador',
    };
  }

  return { stadiumName: raw || 'Estádio', venueCity: 'Salvador' };
}

function parseTimeHm(raw: string): string | null {
  const match = raw.match(/(\d{1,2}):(\d{2})/);
  if (!match) return null;
  const hh = match[1]!.padStart(2, '0');
  return `${hh}:${match[2]}`;
}

export function parseFbfGameDetailHtml(html: string, fbfGameId: number): ParsedFbfGameDetail | null {
  const $ = cheerio.load(html);
  const homeTeam = $('.team-name-left').first().text().trim();
  const awayTeam = $('.team-name-right').first().text().trim();
  if (!homeTeam || !awayTeam) return null;

  const metaBlock = $('.detail-soccer').first().text().replace(/\s+/g, ' ').trim();
  const dateYmd = parseBrazilianDateToYmd(metaBlock);
  const timeHm = parseTimeHm(metaBlock);
  if (!dateYmd || !timeHm) return null;

  let venueName = '';
  const pinParent = $('.detail-soccer .fa-location-pin').first().parent();
  if (pinParent.length) {
    venueName = pinParent.text().replace(/\s+/g, ' ').trim();
  }
  venueName = venueName.replace(/^\s*[^A-Za-zÀ-ú0-9]*/, '').trim();
  if (!venueName) {
    venueName = 'Estádio';
  }

  return { fbfGameId, homeTeam, awayTeam, venueName, dateYmd, timeHm };
}

export function mapFbfGameToFixture(
  detail: ParsedFbfGameDetail,
  leagueId: number,
  leagueName: string,
  season: number
): ApiFootballFixtureResponseItem {
  const leagueDisplayName =
    detail.homeCompetitionLabel?.trim() ||
    leagueName;
  const venue = normalizeFbfBaianoVenue(detail.venueName);
  const startIso = `${detail.dateYmd}T${detail.timeHm}:00-03:00`;
  const startMs = Date.parse(startIso);
  return {
    fixture: {
      id: detail.fbfGameId,
      date: startIso,
      timestamp: Number.isFinite(startMs) ? Math.floor(startMs / 1000) : 0,
      status: { short: 'NS' },
      venue: { name: venue.stadiumName, city: venue.venueCity },
    },
    league: { id: leagueId, name: leagueDisplayName, season },
    teams: {
      home: { id: 0, name: detail.homeTeam },
      away: { id: 0, name: detail.awayTeam },
    },
  };
}

async function fetchHtmlWithRetry(url: string): Promise<{ html: string; apiRequests: number }> {
  let lastError: Error | null = null;
  for (let attempt = 1; attempt <= API_FOOTBALL_HTTP_MAX_ATTEMPTS; attempt += 1) {
    try {
      const res = await fetch(url, {
        method: 'GET',
        headers: {
          Accept: 'text/html,application/xhtml+xml',
          'User-Agent': 'TaRolandoFootballCollect/1.0 (+https://github.com)',
        },
        signal: apiFootballHttpAbortSignal(),
      });
      if (isApiFootballRetryableHttpStatus(res.status) && attempt < API_FOOTBALL_HTTP_MAX_ATTEMPTS) {
        await sleepMs(API_FOOTBALL_RETRY_BASE_DELAY_MS);
        continue;
      }
      if (!res.ok) {
        throw new Error(`FBF HTTP ${res.status} (${url})`);
      }
      const html = await res.text();
      return { html, apiRequests: attempt };
    } catch (err: unknown) {
      lastError = err instanceof Error ? err : new Error(String(err));
      if (
        attempt < API_FOOTBALL_HTTP_MAX_ATTEMPTS &&
        isApiFootballTransientFetchError(lastError)
      ) {
        await sleepMs(API_FOOTBALL_RETRY_BASE_DELAY_MS);
        continue;
      }
      throw lastError;
    }
  }
  throw lastError ?? new Error(`FBF falha ao buscar ${url}`);
}

export function parseFbfHomeCompetitionLabelFromCardText(raw: string): string | undefined {
  const text = raw.replace(/\s+/g, ' ').trim();
  if (!text) return undefined;
  const withoutDate = text.replace(/\d{2}\/\d{2}\/\d{4}.*$/, '').trim();
  return withoutDate.replace(/\s+[-–]\s*$/, '').trim() || undefined;
}

export function extractFbfGamesFromHomeHtml(
  html: string
): Array<{ gameId: number; homeCompetitionLabel?: string }> {
  const $ = cheerio.load(html);
  const byId = new Map<number, { gameId: number; homeCompetitionLabel?: string }>();

  $('a[href*="/jogo/detalhes/"]').each((_, el) => {
    const href = $(el).attr('href') ?? '';
    const match = href.match(/\/jogo\/detalhes\/(\d+)/);
    if (!match) return;
    const gameId = Number(match[1]);
    if (!Number.isFinite(gameId) || gameId <= 0) return;

    const grid = $(el).closest('.grid-item');
    const labelRaw = grid.find('.data-hora-card-jogo span.text-bold').first().text();
    const homeCompetitionLabel = parseFbfHomeCompetitionLabelFromCardText(labelRaw);

    const existing = byId.get(gameId);
    if (!existing) {
      byId.set(gameId, { gameId, homeCompetitionLabel });
      return;
    }
    if (!existing.homeCompetitionLabel && homeCompetitionLabel) {
      byId.set(gameId, { gameId, homeCompetitionLabel });
    }
  });

  const re = /\/jogo\/detalhes\/(\d+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    const gameId = Math.floor(Number(m[1]));
    if (Number.isFinite(gameId) && gameId > 0 && !byId.has(gameId)) {
      byId.set(gameId, { gameId });
    }
  }

  return [...byId.values()];
}

export type FetchFbfBaianoFixturesResult = {
  fixtures: ApiFootballFixtureResponseItem[];
  apiRequests: number;
};

export async function fetchFbfBaianoFixturesInRange(params: {
  leagueId: number;
  leagueName: string;
  season: number;
  fromYmd: string;
  toYmd: string;
}): Promise<FetchFbfBaianoFixturesResult> {
  const homeLabelsByGameId = new Map<number, string | undefined>();
  let apiRequests = 0;

  for (const path of FBF_HOME_PATHS) {
    const { html, apiRequests: reqs } = await fetchHtmlWithRetry(`${FBF_BASE}${path}`);
    apiRequests += reqs;
    for (const entry of extractFbfGamesFromHomeHtml(html)) {
      const current = homeLabelsByGameId.get(entry.gameId);
      if (entry.homeCompetitionLabel) {
        homeLabelsByGameId.set(entry.gameId, entry.homeCompetitionLabel);
      } else if (current === undefined) {
        homeLabelsByGameId.set(entry.gameId, undefined);
      }
    }
    await sleepMs(FOOTBALL_FBF_INTER_GAME_DELAY_MS);
  }

  const gameIds = new Set(homeLabelsByGameId.keys());

  const fixtures: ApiFootballFixtureResponseItem[] = [];

  for (const gameId of gameIds) {
    const { html, apiRequests: reqs } = await fetchHtmlWithRetry(`${FBF_BASE}/jogo/detalhes/${gameId}`);
    apiRequests += reqs;

    const parsed = parseFbfGameDetailHtml(html, gameId);
    if (!parsed) continue;
    const homeCompetitionLabel = homeLabelsByGameId.get(gameId);
    if (homeCompetitionLabel) {
      parsed.homeCompetitionLabel = homeCompetitionLabel;
    }
    if (parsed.dateYmd < params.fromYmd || parsed.dateYmd > params.toYmd) continue;

    const fixture = mapFbfGameToFixture(parsed, params.leagueId, params.leagueName, params.season);
    const kickoffYmd = formatYmdInBahia(new Date(fixture.fixture.date));
    if (kickoffYmd < params.fromYmd || kickoffYmd > params.toYmd) continue;

    fixtures.push(fixture);
    await sleepMs(FOOTBALL_FBF_INTER_GAME_DELAY_MS);
  }

  return { fixtures, apiRequests };
}