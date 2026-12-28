/**
 * Jest: `@ta-rolando/motor-sympla` é ESM (`dist/index.js`).
 * Reexporta só módulos leves do source (sem crawlee/playwright do barrel completo).
 */
export {
  syncEventLocationGeoJson,
  readEventGeoPoint,
  writeEventGeoPoint,
  assertEventGeoQueryable,
} from '../../../motor-sympla/src/eventGeoIntegrity';
export {
  classifyEventCategory,
  classifyAndNormalizeEventCategory,
  normalizeAppEventCategory,
  APP_EVENT_CATEGORY_LABELS,
  APP_EVENT_CATEGORY_VALUES,
} from '../../../motor-sympla/src/eventAppCategory';
export {
  INGEST_GEO_MAX_RADIUS_KM,
  cityGeoTargetFromSlug,
} from '../../../motor-sympla/src/ingestGeoValidation';
export {
  normalizeEventIngestPayload,
  type NormalizeEventIngestOptions,
} from '../../../motor-sympla/src/normalizeEventPayload';
export {
  lookupTouristDistrictByPlaceName,
  lookupTouristDistrictByCitySlug,
  resolveOfficialCitySlugFromDistrictSlug,
  touristDistrictAliasCitySlugsForOfficialSlug,
} from '../../../motor-sympla/src/touristDistrictMunicipalityAliases';