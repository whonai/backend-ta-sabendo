import { computeExpiresAtFromStart } from '../../utils/eventsIngestSchedule';
import {
  applyMunicipalityFieldsToRecord,
  resolveMunicipalityByCitySlug,
} from '../geo/municipalityResolver';
import { normalizeEventPayload } from '../events/normalizeEventPayload';
import { classifyEventVibeTags } from './classifyEventVibeTags';
import { formatEventTitle } from './formatEventTitle';
import { resolveFixtureLocation } from './stadiums';
import type { ApiFootballFixtureResponseItem } from './apiFootballTypes';
import { attachPublicListScheduleFields } from './apiFootballIngestSchedule';
import { API_FOOTBALL_LEAGUE_LABELS } from './apiFootballLeagues';
import {
  buildSportMatchContextFields,
  parseFbfHomeCompetitionLabel,
} from './sportMatchContext';

const API_FOOTBALL_PUBLIC_CATEGORY = 'Esporte';

const FOOTBALL_MATCH_DURATION_MS = 2.5 * 60 * 60 * 1000;

export type MappedApiFootballEvent = {
  draft: Record<string, unknown>;
  outcome: 'published' | 'pending_location' | 'skipped';
  skipReason?: string;
};

export function mapFixtureToEventDraft(
  item: ApiFootballFixtureResponseItem,
  nowIso: string
): MappedApiFootballEvent {
  const fixtureId = item.fixture?.id;
  if (!fixtureId || !Number.isFinite(fixtureId)) {
    return { draft: {}, outcome: 'skipped', skipReason: 'fixture.id ausente' };
  }

  const home = item.teams?.home?.name?.trim() ?? '';
  const away = item.teams?.away?.name?.trim() ?? '';
  if (!home && !away) {
    return { draft: {}, outcome: 'skipped', skipReason: 'times ausentes' };
  }

  const startIso = item.fixture.date;
  const startDate = new Date(startIso);
  if (Number.isNaN(startDate.getTime())) {
    return { draft: {}, outcome: 'skipped', skipReason: 'data inválida' };
  }

  const leagueId = item.league?.id;
  const leagueName = item.league?.name?.trim() || API_FOOTBALL_LEAGUE_LABELS[leagueId] || 'Futebol';
  const fbfParsed =
    leagueId === 606 ? parseFbfHomeCompetitionLabel(leagueName) : {};
  const competitionForContext = fbfParsed.competition ?? leagueName;
  const sportContext = buildSportMatchContextFields({
    competitionName: competitionForContext,
    round: item.league?.round,
    extraModalityTexts: fbfParsed.modalityNote ? [fbfParsed.modalityNote] : [],
  });
  const title = formatEventTitle(home, away);

  const venue = item.fixture.venue;
  const location = resolveFixtureLocation({
    stadiumName: venue?.name,
    venueCity: venue?.city,
    fallbackAddress: venue?.city ? `${venue?.name ?? 'Estádio'}, ${venue.city}` : undefined,
  });

  if (location.kind === 'unknown') {
    return {
      draft: {},
      outcome: 'skipped',
      skipReason: `cidade não reconhecida (${venue?.city ?? 'sem cidade'})`,
    };
  }

  const expiresAt = new Date(startDate.getTime() + FOOTBALL_MATCH_DURATION_MS);
  const expiresAtNormalized = computeExpiresAtFromStart(startDate, expiresAt.toISOString());

  const vibeTags = classifyEventVibeTags({
    title,
    category: API_FOOTBALL_PUBLIC_CATEGORY,
    leagueName,
  });
  const externalId = String(fixtureId);
  const appId = `api-football-${externalId}`;

  const timeTbd = item.timeTbd === true;

  const baseDraft: Record<string, unknown> = {
    id: appId,
    externalId,
    source: 'api_football',
    title,
    category: API_FOOTBALL_PUBLIC_CATEGORY,
    startDate,
    timeTbd,
    expiresAt: expiresAtNormalized,
    venueName: location.venueName,
    address: location.address,
    citySlug: location.kind === 'exact' ? location.citySlug : location.citySlug,
    isFree: false,
    price: 'Ingressos',
    externalLink: '',
    status: location.kind === 'exact' ? 'published' : 'pending_location',
    vibeTags,
    apiFootballLeagueId: leagueId,
    apiFootballLeagueName: competitionForContext,
    apiFootballRound: item.league?.round ?? undefined,
    ...sportContext,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  if (location.kind === 'exact') {
    const { lat, lng } = location;
    baseDraft.location = { type: 'Point', coordinates: [lng, lat] };
    baseDraft.coordinates = { lat, lng };
    baseDraft.geoPrecision = location.geoPrecision;
    const normalized = normalizeEventPayload(baseDraft, {
      fallbackCitySlug: location.citySlug,
      preserveCuratorialStatus: false,
    });
    normalized.category = API_FOOTBALL_PUBLIC_CATEGORY;
    attachPublicListScheduleFields(normalized);
    return { draft: normalized, outcome: 'published' };
  }

  const pendingDraft: Record<string, unknown> = {
    ...baseDraft,
    status: 'pending_location',
  };
  delete pendingDraft.location;
  delete pendingDraft.coordinates;
  delete pendingDraft.geoPrecision;

  const municipality = resolveMunicipalityByCitySlug(location.citySlug);
  if (municipality) {
    applyMunicipalityFieldsToRecord(pendingDraft, municipality);
  }

  attachPublicListScheduleFields(pendingDraft);

  return { draft: pendingDraft, outcome: 'pending_location' };
}