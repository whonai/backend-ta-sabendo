import {
  extractCitySlugFromAddressOrText,
  municipalityToCitySlug,
} from './eventsCollectionSchema.js';
import { cityGeoTargetFromSlug, isCoordWithinCityRadius } from './ingestGeoValidation.js';
import type { NormalizedSymplaEvent } from './types.js';
import { normalizeSymplaMatchText } from './symplaTextNormalize.js';

export type SymplaEventCityMatchStatus = 'confirmed' | 'unknown' | 'mismatch';

/** Slug da cidade do evento quando cidade/UF ou endereço permitem inferência confiável. */
export function inferSymplaEventCitySlug(event: NormalizedSymplaEvent): string | null {
  const cityName = (event.listing_city_name ?? '').trim();
  const stateCode = (event.listing_state_code ?? '').trim().toUpperCase();
  if (cityName.length >= 2 && /^[A-Z]{2}$/.test(stateCode)) {
    const fromFields = municipalityToCitySlug(cityName, stateCode);
    if (fromFields) return fromFields;
  }

  const addressSlug = extractCitySlugFromAddressOrText(event.address ?? '');
  if (addressSlug) return addressSlug;

  const venueSlug = extractCitySlugFromAddressOrText(event.venue_name ?? '');
  if (venueSlug) return venueSlug;

  const descriptionSlug = extractCitySlugFromAddressOrText(event.description ?? '');
  if (descriptionSlug) return descriptionSlug;

  return null;
}

function slugMatchesTarget(inferred: string, targetCitySlug: string): boolean {
  return normalizeSymplaMatchText(inferred) === normalizeSymplaMatchText(targetCitySlug);
}

/**
 * Confirma se o evento pertence à cidade alvo (slug Sympla).
 * Cidade/UF divergente no JSON ou endereço → `mismatch`. Sem sinal → `unknown` (página individual).
 */
export function symplaEventTargetCityStatus(
  event: NormalizedSymplaEvent,
  targetCitySlug: string
): SymplaEventCityMatchStatus {
  const target = targetCitySlug.trim().toLowerCase();
  if (!target) return 'unknown';

  const inferred = inferSymplaEventCitySlug(event);
  if (inferred) {
    return slugMatchesTarget(inferred, target) ? 'confirmed' : 'mismatch';
  }

  if (
    event.latitude != null &&
    event.longitude != null &&
    Number.isFinite(event.latitude) &&
    Number.isFinite(event.longitude)
  ) {
    const geoTarget = cityGeoTargetFromSlug(target);
    if (isCoordWithinCityRadius(event.latitude, event.longitude, geoTarget)) {
      return 'confirmed';
    }
  }

  return 'unknown';
}

export function symplaEventBelongsToTargetCity(
  event: NormalizedSymplaEvent,
  targetCitySlug: string
): boolean {
  return symplaEventTargetCityStatus(event, targetCitySlug) === 'confirmed';
}