import { shotgunEventPageUrl } from './shotgunConstants';
import {
  shotgunExternalIdFromNumericId,
  shotgunExternalIdFromSlug,
  absolutizeShotgunUrl,
} from './shotgunUrl';
import { readArtistNamesFromUnknown } from './shotgunStructuredExtract';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readString(value: unknown): string | undefined {
  if (typeof value === 'string' && value.trim()) return value.trim();
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return undefined;
}

function readNumber(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim()) {
    const n = Number(value.replace(',', '.'));
    if (Number.isFinite(n)) return n;
  }
  return undefined;
}

export type ShotgunRawEventFields = {
  externalId: string;
  eventSlug: string;
  title: string;
  startDateIso?: string;
  endDateIso?: string;
  venueName?: string;
  municipalityName?: string;
  stateUf?: string;
  citySlug?: string;
  countryIsoCode?: string;
  addressLine?: string;
  lat?: number;
  lng?: number;
  imageUrl?: string;
  sourceUrl: string;
  description?: string;
  priceText?: string;
  isFree?: boolean;
  lineupArtistNames: string[];
};

export function mapShotgunRawEventObject(
  raw: Record<string, unknown>,
  listingCitySlug: string
): ShotgunRawEventFields | null {
  const eventSlug =
    readString(raw.slug) ??
    readString(raw.eventSlug) ??
    readString(raw.handle);
  const title = readString(raw.name) ?? readString(raw.title);
  const startDateIso =
    readString(raw.startTime) ??
    readString(raw.startDate) ??
    readString(raw.startsAt) ??
    readString(raw.start);
  if (!title || !startDateIso) return null;

  const numericId = readString(raw.id);
  const externalId = numericId ? shotgunExternalIdFromNumericId(numericId) : eventSlug ? shotgunExternalIdFromSlug(eventSlug) : '';
  if (!externalId) return null;

  const slugForUrl = eventSlug ?? externalId;
  const url =
    absolutizeShotgunUrl(readString(raw.url) ?? readString(raw.canonicalUrl)) ??
    shotgunEventPageUrl(slugForUrl);

  const geo = isRecord(raw.geolocation) ? raw.geolocation : isRecord(raw.location) ? raw.location : null;
  const geoRecord = geo;
  const nestedGeo = geoRecord && isRecord(geoRecord.geo) ? geoRecord.geo : null;

  const municipalityName =
    readString(raw.city) ??
    readString(geoRecord?.city) ??
    readString(geoRecord?.addressLocality);

  const lat =
    readNumber(raw.latitude) ??
    readNumber(raw.lat) ??
    readNumber(geoRecord?.latitude) ??
    readNumber(nestedGeo?.latitude);
  const lng =
    readNumber(raw.longitude) ??
    readNumber(raw.lng) ??
    readNumber(geoRecord?.longitude) ??
    readNumber(nestedGeo?.longitude);

  const priceAmount =
    readNumber(raw.priceAmount) ??
    readNumber(raw.minPrice) ??
    readNumber(raw.startingPrice);
  const priceCurrency = readString(raw.priceCurrency) ?? readString(raw.currency);
  const priceDisplay = readString(raw.priceDisplay) ?? readString(raw.priceText);
  let priceText = priceDisplay;
  if (!priceText && priceAmount != null) {
    priceText = priceCurrency ? `${priceCurrency} ${priceAmount}` : `R$ ${priceAmount}`;
  }

  const lineupArtistNames = [
    ...readArtistNamesFromUnknown(raw.artists),
    ...readArtistNamesFromUnknown(raw.lineup),
    ...readArtistNamesFromUnknown(raw.artistNames),
    ...readArtistNamesFromUnknown(raw.performers),
  ];

  return {
    externalId,
    eventSlug: slugForUrl,
    title,
    startDateIso,
    endDateIso:
      readString(raw.endTime) ??
      readString(raw.endDate) ??
      readString(raw.endsAt) ??
      readString(raw.end),
    venueName:
      readString(raw.venueName) ??
      readString(raw.venue) ??
      (isRecord(raw.venue) ? readString(raw.venue.name) : undefined) ??
      readString(geoRecord?.name),
    municipalityName,
    stateUf: readString(raw.stateUf) ?? readString(raw.state),
    citySlug: readString(raw.citySlug),
    countryIsoCode:
      readString(raw.countryIsoCode) ??
      readString(geoRecord?.countryIsoCode) ??
      readString(geoRecord?.country),
    addressLine:
      readString(raw.venueAddress) ??
      readString(raw.address) ??
      readString(geoRecord?.street) ??
      readString(geoRecord?.fullAddress),
    lat,
    lng,
    imageUrl:
      readString(raw.imageUrl) ??
      readString(raw.coverImageUrl) ??
      readString(raw.image) ??
      readString(raw.cover),
    sourceUrl: url,
    description: readString(raw.description) ?? readString(raw.descriptionMarkdown),
    priceText,
    isFree: Boolean(raw.isFree) || priceAmount === 0,
    lineupArtistNames,
  };
}