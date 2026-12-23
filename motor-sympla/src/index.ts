export type { NormalizedSymplaEvent, CrawlSymplaOptions, CrawlSymplaResult } from './types.js';
export {
  crawlSymplaCity,
  DEFAULT_CITY_SLUG,
  DEFAULT_MAX_EVENT_PAGES,
  resolveCitySlugFromEnvOrArgv,
  resolveMaxEventPagesFromEnv,
} from './crawlSymplaCity.js';
export { saveEvents, dedupeSymplaEventsByExternalId, defaultOutputPath } from './saveEvents.js';
export {
  upsertSymplaEventsToMongo,
  ensureSymplaEventsIndexes,
  ensureScraperRunsIndexes,
  symplaEventToEventsCollectionDoc,
} from './saveSymplaEventsMongo.js';
export { enrichSymplaEventGeo, resolveSymplaEventGeo } from './symplaGeocodeEnrich.js';
export {
  INGEST_GEO_MAX_RADIUS_KM,
  cityGeoTargetFromSlug,
  type GeoPrecision,
} from './ingestGeoValidation.js';
export { mapSymplaCategoryToApp } from './symplaAppCategory.js';
export type { SymplaAppCategory } from './symplaAppCategory.js';
export {
  APP_EVENT_CATEGORY_LABELS,
  APP_EVENT_CATEGORY_VALUES,
  classifyEventCategory,
  classifyAndNormalizeEventCategory,
  normalizeAppEventCategory,
  appEventCategoryFilterValues,
  type AppEventCategory,
} from './eventAppCategory.js';
export {
  rejectSymplaEventForAppCuration,
  SYMPLA_ALLOWED_CATEGORY_LABELS,
  SYMPLA_BLOCKED_CATEGORY_LABELS,
  SYMPLA_TITLE_KEYWORD_BLACKLIST,
} from './symplaAppCuration.js';
export {
  TIER_1_DAILY,
  TIER_2_WEEKLY,
  SYMPLA_MAX_EVENT_PAGES_TIER_1,
  SYMPLA_MAX_EVENT_PAGES_TIER_2,
  SYMPLA_TIER_2_ROTATION_BATCHES,
  DEFAULT_SYMPLA_SCHEDULE_TZ,
  resolveCitySlugsForTier,
  resolveMaxEventPagesForTier,
  resolveTier2BatchIndex,
  resolveTier2BatchIndexFromSchedule,
  resolveTotalBatches,
  partitionCitySlugsRoundRobin,
  parseSymplaBatchIndex,
  describeSymplaTierBatch,
  sliceCitySlugsForBatch,
  weekdayIndexMon0InTimeZone,
  SYMPLA_TIER_CITIES_PER_BATCH,
} from './cities.js';
export {
  computeSymplaEventExpiresAt,
  bahiaYmdHmToStartDate,
  computeExpiresAtFromStart,
  extractCitySlugFromAddressOrText,
  municipalityToCitySlug,
  legacyUnsetPayload,
  EVENTS_INGEST_LEGACY_UNSET,
} from './eventsCollectionSchema.js';
export {
  normalizeEventIngestPayload,
  type NormalizeEventIngestOptions,
} from './normalizeEventPayload.js';
export {
  applyTouristDistrictMunicipalityRemap,
  lookupTouristDistrictByCitySlug,
  lookupTouristDistrictByPlaceName,
  preserveTouristDistrictLabelOnEventDoc,
  remapTouristDistrictToOfficialMunicipality,
  resolveOfficialCitySlugFromDistrictSlug,
  touristDistrictAliasCitySlugsForOfficialSlug,
  type RemappedOfficialMunicipality,
  type TouristDistrictMunicipality,
} from './touristDistrictMunicipalityAliases.js';
export {
  assertEventGeoQueryable,
  readEventGeoPoint,
  syncEventLocationGeoJson,
  writeEventGeoPoint,
} from './eventGeoIntegrity.js';
export type { IngestEventsCollectionDoc } from './eventsCollectionSchema.js';
export {
  resolveSymplaListingWeekDateWindow,
  eventStartWithinListingWeekWindow,
  eventWithinListingWeekWindow,
  eventStartAfterListingWeekWindow,
  SYMPLA_DEFAULT_LISTING_WINDOW_DAYS,
} from './symplaCollectFilter.js';
export { selectSymplaListingWorkItems } from './symplaListingWorkSelection.js';
export {
  SymplaListingEarlyStop,
  SYMPLA_LISTING_EARLY_STOP_CONSECUTIVE,
} from './symplaListingEarlyStop.js';
export { parseSymplaEventPage } from './parseSymplaEventPage.js';
export {
  symplaListingUrl,
  symplaExternalIdFromUrl,
  normalizeSymplaEventUrl,
  isSymplaEventRequestUrl,
} from './symplaUrl.js';
export { jitterSleep, SYMPLA_CITY_SWITCH_DELAY_MS } from './symplaCrawlDelays.js';
export { buildSymplaLaunchOptions } from './symplaLaunchContext.js';
export {
  SYMPLA_MAX_REQUESTS_PER_CRAWL,
  SYMPLA_MAX_REQUESTS_PER_CITY,
  resolveSymplaMaxRequestsPerCity,
  resolveSymplaMaxRequestsPerCrawl,
} from './symplaCrawlLimits.js';
export {
  SYMPLA_REJECTED_CACHE_COLLECTION,
  findRecentlyRejectedSymplaExternalIds,
} from './symplaListingRejectCacheMongo.js';
export {
  findRecentlyUpdatedSymplaExternalIds,
  symplaEventUpdatedAtMs,
  SYMPPLA_MONGO_FRESH_WINDOW_MS,
} from './symplaMongoFreshSkip.js';
export { symplaIgnoreCache } from './symplaIgnoreCache.js';
export { sanitizeArtistsList } from './sanitizeArtistsList.js';
export {
  SYMPLA_EVENT_ARTISTS_EXTRACTION_RULES,
  parseSymplaEventArtists,
  symplaEventLikelyWithoutArtisticLineup,
} from './symplaEventArtistsExtraction.js';