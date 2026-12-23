import {
  extractCitySlugFromAddressOrText,
  municipalityToCitySlug,
} from './eventsCollectionSchema.js';
import { cityGeoTargetFromSlug, isCoordWithinCityRadius } from './ingestGeoValidation.js';
import type { NormalizedSymplaEvent } from './types.js';
import { normalizeSymplaMatchText } from './symplaTextNormalize.js';

export type SymplaEventCityMatchStatus = 'confirmed' | 'unknown' | 'mismatch';

export type SymplaEventCityMatchOptions = {
  /** Evento descoberto na vitrine de `targetCitySlug` — confia na cidade da listagem salvo outra explícita. */
  fromCityListing?: boolean;
};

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

/** Nome do município a partir do slug Sympla (`salvador-ba` → `salvador`). */
export function municipalityTokenFromCitySlug(citySlug: string): string | null {
  const trimmed = citySlug.trim().toLowerCase();
  const match = trimmed.match(/^(.+)-([a-z]{2})$/);
  if (!match) return null;
  return match[1]!.replace(/-/g, ' ').trim() || null;
}

/** Título ou descrição menciona o município da vitrine (sem exigir sufixo `- UF`). */
export function symplaEventTextMentionsCitySlug(text: string, targetCitySlug: string): boolean {
  const token = municipalityTokenFromCitySlug(targetCitySlug);
  if (!token) return false;
  const normalized = normalizeSymplaMatchText(text);
  const cityNorm = normalizeSymplaMatchText(token);
  if (!cityNorm) return false;
  const re = new RegExp(`(?:^|[^a-z0-9])${cityNorm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:[^a-z0-9]|$)`);
  return re.test(normalized);
}

function explicitListingCitySlug(event: NormalizedSymplaEvent): string | null {
  const cityName = (event.listing_city_name ?? '').trim();
  const stateCode = (event.listing_state_code ?? '').trim().toUpperCase();
  if (cityName.length >= 2 && /^[A-Z]{2}$/.test(stateCode)) {
    return municipalityToCitySlug(cityName, stateCode) || null;
  }
  return null;
}

function explicitAddressCitySlug(event: NormalizedSymplaEvent): string | null {
  return extractCitySlugFromAddressOrText(event.address ?? '');
}

/** Outra cidade com padrão explícito `Cidade - UF` em título/descrição. */
function explicitCitySlugFromTitleOrDescription(
  event: NormalizedSymplaEvent,
  targetCitySlug: string
): string | null {
  for (const text of [event.title, event.description]) {
    if (!text?.trim()) continue;
    const slug = extractCitySlugFromAddressOrText(text);
    if (slug && !slugMatchesTarget(slug, targetCitySlug)) return slug;
  }
  return null;
}

/** Cidade explícita no payload que contradiz a vitrine (não usa heurística fraca de `venue_name`). */
export function symplaEventExplicitDifferentCitySlug(
  event: NormalizedSymplaEvent,
  targetCitySlug: string
): string | null {
  const fromListing = explicitListingCitySlug(event);
  if (fromListing && !slugMatchesTarget(fromListing, targetCitySlug)) return fromListing;

  const fromAddress = explicitAddressCitySlug(event);
  if (fromAddress && !slugMatchesTarget(fromAddress, targetCitySlug)) return fromAddress;

  const fromText = explicitCitySlugFromTitleOrDescription(event, targetCitySlug);
  if (fromText) return fromText;

  return null;
}

function geoConfirmsTarget(event: NormalizedSymplaEvent, targetCitySlug: string): boolean {
  if (
    event.latitude == null ||
    event.longitude == null ||
    !Number.isFinite(event.latitude) ||
    !Number.isFinite(event.longitude)
  ) {
    return false;
  }
  const geoTarget = cityGeoTargetFromSlug(targetCitySlug);
  return isCoordWithinCityRadius(event.latitude, event.longitude, geoTarget);
}

function symplaEventTargetCityStatusFromListing(
  event: NormalizedSymplaEvent,
  targetCitySlug: string
): SymplaEventCityMatchStatus {
  const inferred = inferSymplaEventCitySlug(event);
  if (inferred && slugMatchesTarget(inferred, targetCitySlug)) return 'confirmed';

  const prose = [event.title ?? '', event.description ?? ''].join('\n');
  if (symplaEventTextMentionsCitySlug(prose, targetCitySlug)) return 'confirmed';

  if (symplaEventExplicitDifferentCitySlug(event, targetCitySlug)) return 'mismatch';

  if (geoConfirmsTarget(event, targetCitySlug)) return 'confirmed';

  return 'unknown';
}

/**
 * Confirma se o evento pertence à cidade alvo (slug Sympla).
 * Na vitrine, `unknown` é aceito no gate de qualidade; `mismatch` só com cidade explícita divergente.
 */
export function symplaEventTargetCityStatus(
  event: NormalizedSymplaEvent,
  targetCitySlug: string,
  options?: SymplaEventCityMatchOptions
): SymplaEventCityMatchStatus {
  const target = targetCitySlug.trim().toLowerCase();
  if (!target) return 'unknown';

  if (options?.fromCityListing) {
    return symplaEventTargetCityStatusFromListing(event, targetCitySlug);
  }

  const inferred = inferSymplaEventCitySlug(event);
  if (inferred) {
    return slugMatchesTarget(inferred, target) ? 'confirmed' : 'mismatch';
  }

  if (geoConfirmsTarget(event, targetCitySlug)) return 'confirmed';

  return 'unknown';
}

export function symplaEventBelongsToTargetCity(
  event: NormalizedSymplaEvent,
  targetCitySlug: string,
  options?: SymplaEventCityMatchOptions
): boolean {
  return symplaEventTargetCityStatus(event, targetCitySlug, options) === 'confirmed';
}