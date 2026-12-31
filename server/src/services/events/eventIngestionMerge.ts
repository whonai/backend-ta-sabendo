import { formatYmdInBahia } from '../../utils/eventSchedule';

/** Similaridade mínima entre títulos normalizados para considerar o mesmo evento. */
export const TITLE_SIMILARITY_MATCH_MIN = 0.75;

/** Janela de horário (minutos) para match no mesmo local. */
export const VENUE_TIME_MATCH_WINDOW_MINUTES = 60;

/** Distância máxima (metros) para considerar o mesmo pino. */
export const VENUE_COORD_MATCH_MAX_METERS = 150;

export const EVENT_INGEST_CANDIDATE_QUERY_LIMIT = 500;

export const EVENT_INGEST_LOG_PREFIX = '[event-ingest]';

/** Fontes oficiais / bilheteria que podem substituir link e horário de Instagram. */
export const OFFICIAL_TICKET_SOURCES = [
  'sympla',
  'sesc',
  'arena_fonte_nova',
  'ticketmaker',
  'meubilhete',
  'ingresse',
  'bilheteria_digital',
  'shotgun',
] as const;

export const OFFICIAL_TICKET_SOURCE_RANK = 80;

export const MANUAL_EVENT_SOURCE = 'manual';

export const MANUAL_EVENT_SOURCE_RANK = 100;

/**
 * Quanto maior, mais a fonte pode preencher horário, link, imagem e geo.
 * manual > bilheterias oficiais > instagram.
 */
export const EVENT_SOURCE_RELIABILITY_RANK: Record<string, number> = {
  manual: MANUAL_EVENT_SOURCE_RANK,
  curator_map: 95,
  arena_fonte_nova: OFFICIAL_TICKET_SOURCE_RANK,
  sesc: OFFICIAL_TICKET_SOURCE_RANK,
  sympla: OFFICIAL_TICKET_SOURCE_RANK,
  ticketmaker: OFFICIAL_TICKET_SOURCE_RANK,
  meubilhete: OFFICIAL_TICKET_SOURCE_RANK,
  ingresse: OFFICIAL_TICKET_SOURCE_RANK,
  bilheteria_digital: OFFICIAL_TICKET_SOURCE_RANK,
  shotgun: OFFICIAL_TICKET_SOURCE_RANK,
  api_football: OFFICIAL_TICKET_SOURCE_RANK,
  organizer: 70,
  user: 65,
  flyer_ia: 55,
  curated: 50,
  instagram: 40,
};

export const DEFAULT_EVENT_SOURCE_RELIABILITY_RANK = 30;

const TITLE_DEDUP_STOPWORDS = new Set([
  'show',
  'festa',
  'edicao',
  'turne',
  'tour',
  'evento',
  'eventos',
  'apresenta',
  'apresentacao',
  'ao',
  'vivo',
  'live',
  'a',
  'o',
  'os',
  'as',
  'de',
  'da',
  'do',
  'das',
  'dos',
  'e',
  'em',
  'no',
  'na',
  'nos',
  'nas',
  'com',
  'para',
  'por',
  'um',
  'uma',
]);

const CLOSED_OUT_EVENT_STATUSES = ['rejected', 'filtered_out'];

const PLACEHOLDER_IMAGE_SNIPPET = 'images.unsplash.com/photo-1514525253161';

const FREE_PRICE_PATTERN = /gratuito|gr[aá]tis|\b0800\b|entrada franca|\bfree\b/i;

const VAGUE_PRICE_LABELS = new Set(['', 'ingressos', 'a confirmar', 'undefined', 'null']);

/** Texto curto demais para valer a pena anexar na descrição já existente. */
export const DESCRIPTION_UNIQUE_APPEND_MIN_CHARS = 40;

const BAHIA_TIME_ZONE = 'America/Bahia';

const ENGAGEMENT_FIELDS = [
  'interestedCount',
  'goingCount',
  'currentAttendees',
  'confirmationsCount',
  'disputesCount',
  'evidenceCount',
  'reliabilityScore',
  'hasUserRsvpGoing',
  'hasUserRsvpInterested',
  'hasUserCheckedIn',
  'hasUserConfirmed',
  'createdBy',
  'eventPushNotifiedAt',
  'eventPushLastSent',
  'eventPushLastSubscriptionCount',
  'submittedByUserId',
] as const;

const GEO_FIELDS = [
  'coordinates',
  'location',
  'geoPrecision',
  'venueName',
  'address',
  'neighborhood',
  'venueId',
  'citySlug',
  'municipalityName',
  'municipalityUf',
  'municipalityIbgeId',
] as const;

export type EventMatchReason = 'id' | 'external_id' | 'url' | 'title' | 'venue_time';

export type EventMatch = {
  doc: Record<string, unknown>;
  reason: EventMatchReason;
};

export type LinkedEventSource = {
  source: string;
  externalId: string;
  url?: string;
};

export type EventFieldProvenance = Record<string, string>;

export function sourceReliabilityRank(source: string): number {
  return EVENT_SOURCE_RELIABILITY_RANK[source] ?? DEFAULT_EVENT_SOURCE_RELIABILITY_RANK;
}

export function isOfficialTicketSource(source: string): boolean {
  return (OFFICIAL_TICKET_SOURCES as readonly string[]).includes(source);
}

export function isAutomaticEventSource(source: string): boolean {
  return source !== MANUAL_EVENT_SOURCE;
}

export function isProtectedManualEvent(doc: Record<string, unknown>): boolean {
  return doc.manualOverride === true || String(doc.source || '') === MANUAL_EVENT_SOURCE;
}

export function isManuallyEditedEvent(doc: Record<string, unknown>): boolean {
  return doc.manuallyEdited === true;
}

export function normalizeTitleForDedup(title: string): string {
  const ascii = title
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ');
  return ascii
    .split(/\s+/)
    .filter((word) => word && !TITLE_DEDUP_STOPWORDS.has(word))
    .join(' ');
}

export function titleSimilarity(left: string, right: string): number {
  if (!left || !right) return 0;
  if (left === right) return 1;
  const shorter = left.length <= right.length ? left : right;
  const longer = left.length <= right.length ? right : left;
  const dice = diceCoefficient(left, right);
  if (shorter.length >= 8 && longer.includes(shorter)) return Math.max(dice, 0.9);
  return dice;
}

export function eventDateKey(doc: Record<string, unknown>): string {
  const rawDate = String(doc.date || '').trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(rawDate)) return rawDate.slice(0, 10);
  const start = coerceDate(doc.startDate);
  if (!start) return '';
  return formatYmdInBahia(start);
}

export function eventCityKey(doc: Record<string, unknown>): string {
  const slug = String(doc.citySlug || doc.city_slug || '')
    .trim()
    .toLowerCase();
  if (slug) return slug;
  const name = String(doc.municipalityName || '').trim();
  if (!name) return '';
  const nameSlug = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const uf = String(doc.municipalityUf || '')
    .trim()
    .toLowerCase();
  return uf ? `${nameSlug}-${uf}` : nameSlug;
}

export function isSameEventCity(left: string, right: string): boolean {
  if (!left || !right) return false;
  if (left === right) return true;
  const stripUf = (value: string) => value.replace(/-[a-z]{2}$/, '');
  return stripUf(left) === stripUf(right);
}

export function isUsableEventImage(value: unknown): boolean {
  const url = String(value || '').trim();
  if (!url || url.includes(PLACEHOLDER_IMAGE_SNIPPET)) return false;
  if (url.startsWith('data:image/')) return url.length > 200;
  return /^https?:\/\//i.test(url);
}

export function readEventSources(doc: Record<string, unknown>): string[] {
  const fromList = Array.isArray(doc.sources) ? doc.sources.map((item) => String(item).trim()) : [];
  const primary = String(doc.source || '').trim();
  const unique = new Set(fromList.filter(Boolean));
  if (primary) unique.add(primary);
  return [...unique];
}

export function readLinkedSources(doc: Record<string, unknown>): LinkedEventSource[] {
  if (!Array.isArray(doc.linkedSources)) return [];
  const links: LinkedEventSource[] = [];
  for (const row of doc.linkedSources) {
    if (!row || typeof row !== 'object') continue;
    const source = String((row as LinkedEventSource).source || '').trim();
    const externalId = String((row as LinkedEventSource).externalId || '').trim();
    if (!source || !externalId) continue;
    const url = String((row as LinkedEventSource).url || '').trim();
    links.push(url ? { source, externalId, url } : { source, externalId });
  }
  return links;
}

export function buildEventIdentityFilter(
  payload: Record<string, unknown>,
  options?: { bindToId?: boolean }
): Record<string, unknown> | null {
  const id = String(payload.id || '').trim();
  if (options?.bindToId) return id ? { id } : null;

  const or: Record<string, unknown>[] = [];
  if (id) or.push({ id });
  const source = String(payload.source || '').trim();
  const externalId = String(payload.externalId || payload.external_id || '').trim();
  if (source && externalId) {
    or.push({ source, externalId });
    or.push({ source, external_id: externalId });
    or.push({ linkedSources: { $elemMatch: { source, externalId } } });
  }
  if (!or.length) return null;
  return or.length === 1 ? or[0]! : { $or: or };
}

export function buildEventFuzzyFilter(payload: Record<string, unknown>): Record<string, unknown> | null {
  const dateYmd = eventDateKey(payload);
  const urls = collectComparableUrls(payload);
  const or: Record<string, unknown>[] = [];
  if (dateYmd) {
    const bounds = bahiaDayBounds(dateYmd);
    or.push({ date: dateYmd });
    or.push({ startDate: { $gte: bounds.start, $lt: bounds.end } });
  }
  if (urls.length) or.push({ externalLink: { $in: urls } });
  if (!or.length) return null;
  return {
    status: { $nin: CLOSED_OUT_EVENT_STATUSES },
    $or: or,
  };
}

function hasSharedArtist(left: Record<string, unknown>, right: Record<string, unknown>): boolean {
  const toNormSet = (doc: Record<string, unknown>): Set<string> => {
    if (!Array.isArray(doc.artists)) return new Set();
    return new Set(
      doc.artists
        .map((a) => normalizeTitleForDedup(String(a || '')))
        .filter((a) => a.length >= 3)
    );
  };
  const leftSet = toNormSet(left);
  if (leftSet.size === 0) return false;
  const rightSet = toNormSet(right);
  for (const artist of leftSet) {
    if (rightSet.has(artist)) return true;
  }
  return false;
}

export function matchExistingEvent(
  incoming: Record<string, unknown>,
  candidates: Record<string, unknown>[],
  options?: { bindToId?: boolean; identityOnly?: boolean }
): EventMatch | null {
  const incomingId = String(incoming.id || '').trim();
  if (options?.bindToId) {
    const found = candidates.find((row) => String(row.id || '') === incomingId);
    return found ? { doc: found, reason: 'id' } : null;
  }

  const identity = candidates.find((row) => isSameIdentity(incoming, row));
  if (identity) {
    const sameId = incomingId && String(identity.id || '') === incomingId;
    return { doc: identity, reason: sameId ? 'id' : 'external_id' };
  }
  if (options?.identityOnly) return null;

  const dateKey = eventDateKey(incoming);
  if (!dateKey) return null;
  const cityKey = eventCityKey(incoming);

  const pool = candidates.filter((row) => {
    if (isClosedOutStatus(String(row.status || ''))) return false;
    if (eventDateKey(row) !== dateKey) return false;
    const rowCity = eventCityKey(row);
    if (cityKey && rowCity) {
      return isSameEventCity(rowCity, cityKey);
    }
    // Se um dos posts omitiu a cidade (ex: contagem regressiva), só compara se o local/GPS bater
    return isSameVenue(incoming, row);
  });

  const incomingUrl = normalizeComparableUrl(readOfficialUrl(incoming));
  if (incomingUrl) {
    const byUrl = pool.find((row) => normalizeComparableUrl(readOfficialUrl(row)) === incomingUrl);
    if (byUrl) return { doc: byUrl, reason: 'url' };
  }

  const incomingTitle = normalizeTitleForDedup(String(incoming.title || ''));
  if (incomingTitle) {
    let best: { doc: Record<string, unknown>; score: number } | null = null;
    for (const row of pool) {
      const otherTitle = normalizeTitleForDedup(String(row.title || ''));
      if (!otherTitle) continue;
      const score = titleSimilarity(incomingTitle, otherTitle);
      if (score < TITLE_SIMILARITY_MATCH_MIN) continue;
      if (!best || score > best.score) best = { doc: row, score };
    }
    if (best) return { doc: best.doc, reason: 'title' };
  }

  // Match por artista em comum na mesma data + cidade/local (pega reposts e viradas de lote com título diferente)
  for (const row of pool) {
    if (hasSharedArtist(incoming, row)) {
      return { doc: row, reason: 'title' };
    }
  }

  // Match por mesmo local (bar/casa) + horário compatível (ou horário ausente em post de contagem regressiva)
  const incomingMinutes = clockMinutes(incoming);
  for (const row of pool) {
    if (!isSameVenue(incoming, row)) continue;
    const otherMinutes = clockMinutes(row);
    if (incomingMinutes != null && otherMinutes != null) {
      if (Math.abs(otherMinutes - incomingMinutes) > VENUE_TIME_MATCH_WINDOW_MINUTES) continue;
    }
    const otherTitle = normalizeTitleForDedup(String(row.title || ''));
    if (incomingTitle && otherTitle) {
      const score = titleSimilarity(incomingTitle, otherTitle);
      // Limiar mais flexível (0.45) quando já confirmamos que é o mesmo estabelecimento na mesma data
      if (score < Math.min(TITLE_SIMILARITY_MATCH_MIN, 0.45)) continue;
    }
    return { doc: row, reason: 'venue_time' };
  }

  return null;
}

export function buildInsertDocument(
  incoming: Record<string, unknown>,
  options?: { manualOverride?: boolean; manuallyEdited?: boolean }
): Record<string, unknown> {
  const doc = omitUndefined(stripMongoInternals({ ...incoming }));
  const source = String(doc.source || 'unknown').trim() || 'unknown';
  doc.source = source;
  doc.sources = unionSources(doc, incoming, source);
  doc.linkedSources = unionLinkedSources(doc, incoming);
  doc.fieldProvenance = provenanceForFilledFields(doc, source, {});
  stampScheduleAliases(doc);
  if (!doc.id) doc.id = crypto.randomUUID();
  if (!doc.createdAt) doc.createdAt = new Date().toISOString();
  doc.updatedAt = new Date().toISOString();
  if (options?.manualOverride) doc.manualOverride = true;
  if (options?.manuallyEdited) doc.manuallyEdited = true;
  return doc;
}

export function mergeEventRecords(
  existing: Record<string, unknown>,
  incoming: Record<string, unknown>,
  options?: { authoritative?: boolean; manualOverride?: boolean; manuallyEdited?: boolean }
): { doc: Record<string, unknown>; action: 'merge' | 'merge_protected' } {
  const incomingSource = String(incoming.source || '').trim() || 'unknown';
  if (options?.authoritative) {
    return {
      doc: mergeAuthoritative(
        existing,
        incoming,
        incomingSource,
        options.manualOverride === true,
        options.manuallyEdited === true
      ),
      action: 'merge',
    };
  }
  if (isManuallyEditedEvent(existing) && isAutomaticEventSource(incomingSource)) {
    return {
      doc: mergeManuallyEditedTechnicalOnly(existing, incoming, incomingSource),
      action: 'merge_protected',
    };
  }
  if (isProtectedManualEvent(existing) && isAutomaticEventSource(incomingSource)) {
    return {
      doc: mergeProtected(existing, incoming, incomingSource),
      action: 'merge_protected',
    };
  }
  return {
    doc: mergeEnriched(existing, incoming, incomingSource, options?.manualOverride === true),
    action: 'merge',
  };
}

function mergeAuthoritative(
  existing: Record<string, unknown>,
  incoming: Record<string, unknown>,
  incomingSource: string,
  manualOverride: boolean,
  manuallyEdited: boolean
): Record<string, unknown> {
  const merged = stripMongoInternals({ ...existing });
  for (const [key, value] of Object.entries(incoming)) {
    if (value === undefined) continue;
    if (key === 'id' || key === '_id' || key === 'createdAt' || key === 'sources' || key === 'linkedSources') {
      continue;
    }
    merged[key] = value;
  }
  merged.id = existing.id || incoming.id;
  merged.createdAt = existing.createdAt || incoming.createdAt || new Date().toISOString();
  merged.updatedAt = new Date().toISOString();
  merged.sources = unionSources(existing, incoming, incomingSource);
  merged.linkedSources = unionLinkedSources(existing, incoming);
  if (!merged.source) merged.source = incomingSource;
  if (manualOverride || existing.manualOverride === true) merged.manualOverride = true;
  if (manuallyEdited || existing.manuallyEdited === true) merged.manuallyEdited = true;
  const provenance = readProvenance(existing);
  merged.fieldProvenance = provenanceForFilledFields(merged, incomingSource, provenance);
  return omitUndefined(merged);
}

function mergeManuallyEditedTechnicalOnly(
  existing: Record<string, unknown>,
  incoming: Record<string, unknown>,
  incomingSource: string
): Record<string, unknown> {
  const merged = stripMongoInternals({ ...existing });
  merged.id = existing.id;
  merged.createdAt = existing.createdAt || incoming.createdAt;
  merged.updatedAt = new Date().toISOString();
  merged.manuallyEdited = true;
  merged.manualOverride = existing.manualOverride === true ? true : undefined;
  merged.sources = unionSources(existing, incoming, incomingSource);
  merged.linkedSources = unionLinkedSources(existing, incoming);
  const seenAt = String(incoming.lastSeenAt || '').trim();
  merged.lastSeenAt = seenAt || new Date().toISOString();
  restoreEngagement(merged, existing);
  return omitUndefined(merged);
}

function mergeProtected(
  existing: Record<string, unknown>,
  incoming: Record<string, unknown>,
  incomingSource: string
): Record<string, unknown> {
  const merged = stripMongoInternals({ ...existing });
  for (const [key, value] of Object.entries(incoming)) {
    if (value === undefined || isEngagementField(key)) continue;
    if (key === 'id' || key === 'source' || key === 'externalId' || key === 'status') continue;
    if (key === 'sources' || key === 'linkedSources' || key === 'fieldProvenance') continue;
    if (isBlank(merged[key]) && !isBlank(value)) merged[key] = value;
  }
  merged.id = existing.id;
  merged.createdAt = existing.createdAt || incoming.createdAt;
  merged.updatedAt = new Date().toISOString();
  merged.manualOverride = true;
  merged.sources = unionSources(existing, incoming, incomingSource);
  merged.linkedSources = unionLinkedSources(existing, incoming);
  restoreEngagement(merged, existing);
  return omitUndefined(merged);
}

function mergeEnriched(
  existing: Record<string, unknown>,
  incoming: Record<string, unknown>,
  incomingSource: string,
  manualOverride: boolean
): Record<string, unknown> {
  const existingSource = String(existing.source || '').trim();
  const existingRank = sourceReliabilityRank(provenanceSource(existing, 'source', existingSource));
  const incomingRank = sourceReliabilityRank(incomingSource);
  const merged = stripMongoInternals({ ...existing });
  const provenance = readProvenance(existing);

  merged.title = preferRicherTitle(String(existing.title || ''), String(incoming.title || ''));
  merged.description = preferInformativeText(
    String(existing.description || ''),
    String(incoming.description || '')
  );

  const timeWinner = pickTimeOwner(existing, incoming, provenance, incomingSource);
  applyTimeFields(merged, timeWinner === 'incoming' ? incoming : existing, timeWinner === 'incoming' ? incoming : existing);
  if (timeWinner === 'incoming') provenance.startTime = incomingSource;

  merged.externalLink = pickOfficialLink(existing, incoming, provenance, incomingSource);
  if (merged.externalLink && merged.externalLink === readOfficialUrl(incoming)) {
    provenance.externalLink = incomingSource;
  }

  const image = pickImage(existing, incoming, provenance, incomingSource);
  if (image) merged.imageUrl = image.url;
  if (image?.fromIncoming) provenance.imageUrl = incomingSource;

  const geoLocked = isGeoLocked(existing, provenance, incomingRank);
  if (!geoLocked) {
    applyGeoFields(merged, incoming, existing);
    provenance.coordinates = incomingSource;
  }

  applyPriceFields(merged, existing, incoming, provenance, incomingSource);
  const artists = unionArtists(existing.artists, incoming.artists);
  if (artists) merged.artists = artists;

  if (isBlank(merged.category) && !isBlank(incoming.category)) merged.category = incoming.category;
  if (isBlank(merged.imageUrl) && isUsableEventImage(incoming.imageUrl)) {
    merged.imageUrl = incoming.imageUrl;
    provenance.imageUrl = incomingSource;
  }

  merged.status = pickStatus(
    String(existing.status || ''),
    String(incoming.status || ''),
    existingRank,
    incomingRank
  );
  merged.source = existingSource || incomingSource;
  merged.externalId = existing.externalId || existing.external_id || incoming.externalId || incoming.external_id;
  merged.id = existing.id || incoming.id;
  merged.createdAt = existing.createdAt || incoming.createdAt || new Date().toISOString();
  merged.updatedAt = new Date().toISOString();
  merged.sources = unionSources(existing, incoming, incomingSource);
  merged.linkedSources = unionLinkedSources(existing, incoming);
  merged.fieldProvenance = provenance;
  if (existing.vibeTagsLocked === true) merged.vibeTags = existing.vibeTags;
  if (manualOverride || existing.manualOverride === true) merged.manualOverride = true;
  if (existing.manuallyEdited === true) merged.manuallyEdited = true;
  stampScheduleAliases(merged);
  restoreEngagement(merged, existing);
  return omitUndefined(merged);
}

function pickTimeOwner(
  existing: Record<string, unknown>,
  incoming: Record<string, unknown>,
  provenance: EventFieldProvenance,
  incomingSource: string
): 'existing' | 'incoming' {
  const existingHasClock = clockMinutes(existing) != null && existing.timeTbd !== true;
  const incomingHasClock = clockMinutes(incoming) != null && incoming.timeTbd !== true;
  if (incomingHasClock && !existingHasClock) return 'incoming';
  if (existingHasClock && !incomingHasClock) return 'existing';
  if (!existingHasClock && !incomingHasClock) return 'existing';
  const existingRank = sourceReliabilityRank(provenanceSource(existing, 'startTime', provenance.startTime));
  const incomingRank = sourceReliabilityRank(incomingSource);
  return incomingRank > existingRank ? 'incoming' : 'existing';
}

function applyTimeFields(
  target: Record<string, unknown>,
  winner: Record<string, unknown>,
  _sourceDoc: Record<string, unknown>
): void {
  if (winner.startDate != null) target.startDate = winner.startDate;
  if (winner.endTime != null && String(winner.endTime).trim()) target.endTime = winner.endTime;
  if (winner.expiresAt != null) target.expiresAt = winner.expiresAt;
  if (winner.timeTbd != null) target.timeTbd = winner.timeTbd;
  const minutes = clockMinutes(winner);
  if (minutes != null && winner.timeTbd !== true) {
    target.startTime = formatMinutes(minutes);
    target.timeTbd = false;
  } else if (winner.startTime != null && String(winner.startTime).trim()) {
    target.startTime = winner.startTime;
  }
}

function pickOfficialLink(
  existing: Record<string, unknown>,
  incoming: Record<string, unknown>,
  provenance: EventFieldProvenance,
  incomingSource: string
): string {
  const existingUrl = readOfficialUrl(existing);
  const incomingUrl = readOfficialUrl(incoming);
  if (!incomingUrl) return existingUrl;
  if (!existingUrl) return incomingUrl;
  const existingGeneric = isGenericInstagramUrl(existingUrl);
  const incomingGeneric = isGenericInstagramUrl(incomingUrl);
  if (existingGeneric && !incomingGeneric && isOfficialTicketSource(incomingSource)) return incomingUrl;
  if (!existingGeneric && incomingGeneric) return existingUrl;
  const existingRank = sourceReliabilityRank(provenanceSource(existing, 'externalLink', provenance.externalLink));
  const incomingRank = sourceReliabilityRank(incomingSource);
  if (!incomingGeneric && incomingRank > existingRank) return incomingUrl;
  return existingUrl;
}

function pickImage(
  existing: Record<string, unknown>,
  incoming: Record<string, unknown>,
  provenance: EventFieldProvenance,
  incomingSource: string
): { url: string; fromIncoming: boolean } | null {
  const existingUrl = String(existing.imageUrl || '').trim();
  const incomingUrl = String(incoming.imageUrl || '').trim();
  const existingOk = isUsableEventImage(existingUrl);
  const incomingOk = isUsableEventImage(incomingUrl);
  if (!incomingOk) return existingOk ? { url: existingUrl, fromIncoming: false } : null;
  if (!existingOk) return { url: incomingUrl, fromIncoming: true };
  if (existing.imageValidated === true && sourceReliabilityRank(incomingSource) < MANUAL_EVENT_SOURCE_RANK) {
    return { url: existingUrl, fromIncoming: false };
  }
  const existingRank = sourceReliabilityRank(provenanceSource(existing, 'imageUrl', provenance.imageUrl));
  if (sourceReliabilityRank(incomingSource) > existingRank) return { url: incomingUrl, fromIncoming: true };
  return { url: existingUrl, fromIncoming: false };
}

function isGeoLocked(
  existing: Record<string, unknown>,
  provenance: EventFieldProvenance,
  incomingRank: number
): boolean {
  if (!coordPair(existing)) return false;
  const precision = String(existing.geoPrecision || '');
  const owner = provenanceSource(existing, 'coordinates', provenance.coordinates);
  const existingRank = sourceReliabilityRank(owner);
  if (precision === 'approximate' || precision === 'city_center') {
    return incomingRank <= existingRank;
  }
  if (precision === 'exact' || existingRank >= OFFICIAL_TICKET_SOURCE_RANK) {
    return incomingRank <= existingRank;
  }
  return incomingRank <= existingRank;
}

function applyGeoFields(
  target: Record<string, unknown>,
  incoming: Record<string, unknown>,
  existing: Record<string, unknown>
): void {
  if (!coordPair(incoming) && !String(incoming.venueName || '').trim()) return;
  for (const field of GEO_FIELDS) {
    if (!isBlank(incoming[field])) target[field] = incoming[field];
  }
  if (!coordPair(incoming) && coordPair(existing)) {
    target.coordinates = existing.coordinates;
    target.location = existing.location;
  }
}

function applyPriceFields(
  target: Record<string, unknown>,
  existing: Record<string, unknown>,
  incoming: Record<string, unknown>,
  provenance: EventFieldProvenance,
  incomingSource: string
): void {
  const existingPrice = String(existing.price || '').trim();
  const incomingPrice = String(incoming.price || '').trim();
  const existingConcrete = concretePrice(existingPrice);
  const incomingConcrete = concretePrice(incomingPrice);
  const existingRank = sourceReliabilityRank(provenanceSource(existing, 'price', provenance.price));
  const incomingRank = sourceReliabilityRank(incomingSource);

  if (incomingConcrete && incomingRank > existingRank) {
    target.price = incomingConcrete;
    target.isFree = false;
    provenance.price = incomingSource;
    return;
  }
  if (incomingConcrete && !existingConcrete && incomingRank >= existingRank) {
    target.price = incomingConcrete;
    target.isFree = false;
    provenance.price = incomingSource;
    return;
  }
  if (existingConcrete || existing.isFree === true) return;
  if (isExplicitFree(incoming) && isVaguePrice(existingPrice)) {
    target.isFree = true;
    target.price = incomingPrice || 'Gratuito';
    provenance.price = incomingSource;
  }
}

function pickStatus(
  existingStatus: string,
  incomingStatus: string,
  existingRank: number,
  incomingRank: number
): string {
  if (!incomingStatus) return existingStatus;
  if (!existingStatus) return incomingStatus;
  if (incomingStatus === 'filtered_out' || incomingStatus === 'rejected') return existingStatus;
  if (
    existingStatus === 'published' &&
    (incomingStatus === 'pending' || incomingStatus === 'pending_location' || incomingStatus === 'unconfirmed')
  ) {
    return existingStatus;
  }
  if (
    (existingStatus === 'pending' || existingStatus === 'pending_location') &&
    incomingStatus === 'published' &&
    incomingRank >= OFFICIAL_TICKET_SOURCE_RANK
  ) {
    return 'published';
  }
  if (incomingRank > existingRank) return incomingStatus;
  return existingStatus;
}

function preferRicherTitle(existing: string, incoming: string): string {
  const current = existing.trim();
  const next = incoming.trim();
  if (!current) return next;
  if (!next) return current;
  const currentNorm = normalizeTitleForDedup(current);
  const nextNorm = normalizeTitleForDedup(next);
  if (currentNorm && nextNorm && currentNorm !== nextNorm) {
    if (nextNorm.includes(currentNorm) && next.length > current.length) return next;
    if (currentNorm.includes(nextNorm)) return current;
  }
  return current.length >= next.length ? current : next;
}

function preferInformativeText(existing: string, incoming: string): string {
  const current = existing.trim();
  const next = incoming.trim();
  if (!current) return next;
  if (!next) return current;
  const currentFold = foldText(current);
  const nextFold = foldText(next);
  if (currentFold.includes(nextFold)) return current;
  if (nextFold.includes(currentFold)) return next;
  const currentScore = usefulTextScore(current);
  const nextScore = usefulTextScore(next);
  if (
    currentScore >= DESCRIPTION_UNIQUE_APPEND_MIN_CHARS &&
    nextScore >= DESCRIPTION_UNIQUE_APPEND_MIN_CHARS &&
    !currentFold.includes(nextFold.slice(0, 24))
  ) {
    return `${current}\n\n${next}`;
  }
  return nextScore > currentScore ? next : current;
}

function unionSources(
  existing: Record<string, unknown>,
  incoming: Record<string, unknown>,
  incomingSource: string
): string[] {
  const unique = new Set<string>([...readEventSources(existing), ...readEventSources(incoming)]);
  if (incomingSource) unique.add(incomingSource);
  unique.delete('');
  return [...unique];
}

function unionLinkedSources(
  existing: Record<string, unknown>,
  incoming: Record<string, unknown>
): LinkedEventSource[] {
  const links = [...readLinkedSources(existing)];
  const add = (source: string, externalId: string, url?: string) => {
    if (!source || !externalId) return;
    const already = links.some((link) => link.source === source && link.externalId === externalId);
    if (already) return;
    links.push(url ? { source, externalId, url } : { source, externalId });
  };
  for (const link of readLinkedSources(incoming)) add(link.source, link.externalId, link.url);
  add(
    String(incoming.source || '').trim(),
    String(incoming.externalId || incoming.external_id || '').trim(),
    readOfficialUrl(incoming) || undefined
  );
  add(
    String(existing.source || '').trim(),
    String(existing.externalId || existing.external_id || '').trim(),
    readOfficialUrl(existing) || undefined
  );
  return links;
}

function unionArtists(existing: unknown, incoming: unknown): string[] | undefined {
  const names = [...stringList(existing), ...stringList(incoming)];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const name of names) {
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(name);
  }
  return out.length ? out : undefined;
}

function stampScheduleAliases(doc: Record<string, unknown>): void {
  const dateKey = eventDateKey(doc);
  if (dateKey && !String(doc.date || '').trim()) doc.date = dateKey;
  const minutes = clockMinutes(doc);
  if (minutes != null && doc.timeTbd !== true && !String(doc.startTime || '').trim()) {
    doc.startTime = formatMinutes(minutes);
  }
}

function provenanceForFilledFields(
  doc: Record<string, unknown>,
  source: string,
  base: EventFieldProvenance
): EventFieldProvenance {
  const next = { ...base };
  const fields = ['title', 'description', 'startTime', 'externalLink', 'imageUrl', 'price', 'coordinates'] as const;
  for (const field of fields) {
    if (!isBlank(doc[field]) && !next[field]) next[field] = source;
  }
  return next;
}

function readProvenance(doc: Record<string, unknown>): EventFieldProvenance {
  const raw = doc.fieldProvenance;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: EventFieldProvenance = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    const source = String(value || '').trim();
    if (source) out[key] = source;
  }
  return out;
}

function provenanceSource(doc: Record<string, unknown>, field: string, explicit?: string): string {
  if (explicit) return explicit;
  return String(doc.source || '');
}

function isSameIdentity(incoming: Record<string, unknown>, existing: Record<string, unknown>): boolean {
  const incomingId = String(incoming.id || '').trim();
  const existingId = String(existing.id || '').trim();
  if (incomingId && existingId && incomingId === existingId) return true;
  const source = String(incoming.source || '').trim();
  const externalId = String(incoming.externalId || incoming.external_id || '').trim();
  if (!source || !externalId) return false;
  const existingSource = String(existing.source || '').trim();
  const existingExternalId = String(existing.externalId || existing.external_id || '').trim();
  if (existingSource === source && existingExternalId === externalId) return true;
  return readLinkedSources(existing).some(
    (link) => link.source === source && link.externalId === externalId
  );
}

function isSameVenue(left: Record<string, unknown>, right: Record<string, unknown>): boolean {
  const leftName = normalizeTitleForDedup(String(left.venueName || ''));
  const rightName = normalizeTitleForDedup(String(right.venueName || ''));
  if (leftName && rightName) {
    if (leftName === rightName) return true;
    if (leftName.length >= 5 && (rightName.includes(leftName) || leftName.includes(rightName))) return true;
  }
  const leftCoord = coordPair(left);
  const rightCoord = coordPair(right);
  if (!leftCoord || !rightCoord) return false;
  return haversineMeters(leftCoord, rightCoord) <= VENUE_COORD_MATCH_MAX_METERS;
}

function readOfficialUrl(doc: Record<string, unknown>): string {
  return String(doc.externalLink || doc.ticketUrl || doc.ticket_url || doc.sourceUrl || '').trim();
}

function collectComparableUrls(doc: Record<string, unknown>): string[] {
  const url = readOfficialUrl(doc);
  return url ? [url] : [];
}

function isGenericInstagramUrl(url: string): boolean {
  try {
    const host = new URL(url).hostname.replace(/^www\./, '').toLowerCase();
    return host === 'instagram.com' || host.endsWith('.instagram.com') || host === 'instagr.am';
  } catch {
    return /instagram\.com/i.test(url);
  }
}

function normalizeComparableUrl(url: string): string {
  if (!url) return '';
  try {
    const parsed = new URL(url.trim());
    parsed.hash = '';
    const host = parsed.hostname.replace(/^www\./, '').toLowerCase();
    const path = parsed.pathname.replace(/\/$/, '');
    if (host.includes('instagram.com')) return `${host}${path}`;
    return `${host}${path}${parsed.search}`;
  } catch {
    return url.trim().toLowerCase().replace(/\/$/, '');
  }
}

function clockMinutes(doc: Record<string, unknown>): number | null {
  const raw = String(doc.startTime || '').trim();
  const match = raw.match(/^(\d{1,2}):(\d{2})/);
  if (match) {
    const hour = Number(match[1]);
    const minute = Number(match[2]);
    if (hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59) return hour * 60 + minute;
  }
  const start = coerceDate(doc.startDate);
  if (!start) return null;
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: BAHIA_TIME_ZONE,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(start);
  const hour = Number(parts.find((part) => part.type === 'hour')?.value ?? 'NaN');
  const minute = Number(parts.find((part) => part.type === 'minute')?.value ?? 'NaN');
  if (!Number.isFinite(hour) || !Number.isFinite(minute)) return null;
  return hour * 60 + minute;
}

function formatMinutes(total: number): string {
  const hour = Math.floor(total / 60);
  const minute = total % 60;
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

function coordPair(doc: Record<string, unknown>): { lat: number; lng: number } | null {
  const coordinates = doc.coordinates;
  if (coordinates && typeof coordinates === 'object') {
    const lat = Number((coordinates as { lat?: unknown }).lat);
    const lng = Number((coordinates as { lng?: unknown }).lng);
    if (Number.isFinite(lat) && Number.isFinite(lng)) return { lat, lng };
  }
  const location = doc.location as { type?: string; coordinates?: unknown } | undefined;
  if (location?.type === 'Point' && Array.isArray(location.coordinates) && location.coordinates.length >= 2) {
    const lng = Number(location.coordinates[0]);
    const lat = Number(location.coordinates[1]);
    if (Number.isFinite(lat) && Number.isFinite(lng)) return { lat, lng };
  }
  return null;
}

function haversineMeters(
  left: { lat: number; lng: number },
  right: { lat: number; lng: number }
): number {
  const earthRadiusM = 6_371_000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(right.lat - left.lat);
  const dLng = toRad(right.lng - left.lng);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(left.lat)) * Math.cos(toRad(right.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * earthRadiusM * Math.asin(Math.min(1, Math.sqrt(a)));
}

function bahiaDayBounds(ymd: string): { start: Date; end: Date } {
  const start = new Date(`${ymd}T00:00:00-03:00`);
  return { start, end: new Date(start.getTime() + 24 * 60 * 60 * 1000) };
}

function coerceDate(value: unknown): Date | null {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value;
  if (typeof value === 'string' && value.trim()) {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  return null;
}

function isClosedOutStatus(status: string): boolean {
  return CLOSED_OUT_EVENT_STATUSES.includes(status);
}

function isExplicitFree(doc: Record<string, unknown>): boolean {
  if (doc.isFree === true) return true;
  return FREE_PRICE_PATTERN.test(String(doc.price || ''));
}

function isVaguePrice(price: string): boolean {
  return VAGUE_PRICE_LABELS.has(price.trim().toLowerCase());
}

function concretePrice(price: string): string | null {
  const trimmed = price.trim();
  if (!trimmed || isVaguePrice(trimmed) || FREE_PRICE_PATTERN.test(trimmed)) return null;
  return trimmed;
}

function isBlank(value: unknown): boolean {
  if (value == null) return true;
  if (typeof value === 'string') return value.trim().length === 0;
  if (Array.isArray(value)) return value.length === 0;
  return false;
}

function usefulTextScore(text: string): number {
  return text.replace(/https?:\/\/\S+/g, '').replace(/\s+/g, ' ').trim().length;
}

function foldText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function diceCoefficient(left: string, right: string): number {
  if (left.length < 2 || right.length < 2) return 0;
  const leftGrams = bigramCounts(left);
  const rightGrams = bigramCounts(right);
  let overlap = 0;
  for (const [gram, count] of leftGrams) {
    overlap += Math.min(count, rightGrams.get(gram) || 0);
  }
  return (2 * overlap) / (left.length - 1 + (right.length - 1));
}

function bigramCounts(value: string): Map<string, number> {
  const counts = new Map<string, number>();
  for (let index = 0; index < value.length - 1; index += 1) {
    const gram = value.slice(index, index + 2);
    counts.set(gram, (counts.get(gram) || 0) + 1);
  }
  return counts;
}

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((item) => String(item).trim()).filter(Boolean);
}

function isEngagementField(key: string): boolean {
  return (ENGAGEMENT_FIELDS as readonly string[]).includes(key);
}

function restoreEngagement(target: Record<string, unknown>, existing: Record<string, unknown>): void {
  for (const field of ENGAGEMENT_FIELDS) {
    if (existing[field] !== undefined) target[field] = existing[field];
  }
}

function stripMongoInternals(doc: Record<string, unknown>): Record<string, unknown> {
  const next = { ...doc };
  delete next._id;
  delete next.__v;
  return next;
}

function omitUndefined(doc: Record<string, unknown>): Record<string, unknown> {
  const next: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(doc)) {
    if (value !== undefined) next[key] = value;
  }
  return next;
}
