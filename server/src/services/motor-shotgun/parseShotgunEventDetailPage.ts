import {
  collectJsonLdEvents,
  collectShotgunEventLikeObjects,
  extractJsonLdBlocks,
  extractNextDataJson,
  readArtistNamesFromUnknown,
} from './shotgunStructuredExtract';
import { mapShotgunRawEventObject, type ShotgunRawEventFields } from './shotgunRawEvent';
import { buildShotgunAddress, normalizeShotgunMunicipality } from './shotgunLocation';
import { parseShotgunIsoDateTime, shotgunTimeLikelyTbd } from './shotgunDateParse';

export type ShotgunParsedEventDetail = {
  raw: ShotgunRawEventFields;
  schedule?: {
    date: Date;
    endDate?: Date;
    timeTbd: boolean;
  };
  municipalityName: string;
  stateUf: string;
  citySlug: string;
  address: string;
  lineupArtistNames: string[];
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readString(value: unknown): string | undefined {
  if (typeof value === 'string' && value.trim()) return value.trim();
  return undefined;
}

function detailFromJsonLd(eventNode: Record<string, unknown>, listingCitySlug: string): ShotgunRawEventFields | null {
  const title = readString(eventNode.name);
  const startDateIso = readString(eventNode.startDate);
  if (!title || !startDateIso) return null;

  const slug =
    readString(eventNode.url)?.match(/\/events\/([a-z0-9-]+)/i)?.[1] ??
    title.toLowerCase().replace(/[^a-z0-9]+/g, '-');

  const location = isRecord(eventNode.location) ? eventNode.location : null;
  const addressObj = location && isRecord(location.address) ? location.address : null;
  const geo = location && isRecord(location.geo) ? location.geo : null;

  const mapped = mapShotgunRawEventObject(
    {
      slug,
      name: title,
      startDate: startDateIso,
      endDate: readString(eventNode.endDate),
      description: readString(eventNode.description),
      url: readString(eventNode.url),
      image: readString(eventNode.image) ?? (Array.isArray(eventNode.image) ? eventNode.image[0] : undefined),
      venueName: readString(location?.name),
      address:
        readString(addressObj?.streetAddress) ??
        [
          readString(addressObj?.streetAddress),
          readString(addressObj?.addressLocality),
          readString(addressObj?.addressRegion),
        ]
          .filter(Boolean)
          .join(', '),
      city: readString(addressObj?.addressLocality),
      stateUf: readString(addressObj?.addressRegion),
      latitude: readString(geo?.latitude) ?? geo?.latitude,
      longitude: readString(geo?.longitude) ?? geo?.longitude,
      artists: readArtistNamesFromUnknown(eventNode.performer),
      lineup: readArtistNamesFromUnknown(eventNode.performers),
    },
    listingCitySlug
  );
  return mapped;
}

export function parseShotgunEventDetailPage(
  html: string,
  options: {
    listingCitySlug: string;
    fallback?: Partial<ShotgunRawEventFields>;
  }
): ShotgunParsedEventDetail | null {
  const candidates: Record<string, unknown>[] = [];
  const jsonLdEvents = collectJsonLdEvents(extractJsonLdBlocks(html));
  for (const node of jsonLdEvents) {
    const fromLd = detailFromJsonLd(node, options.listingCitySlug);
    if (fromLd) {
      candidates.push({
        slug: fromLd.eventSlug,
        id: fromLd.externalId,
        name: fromLd.title,
        startTime: fromLd.startDateIso,
        endTime: fromLd.endDateIso,
        description: fromLd.description,
        url: fromLd.sourceUrl,
        imageUrl: fromLd.imageUrl,
        venueName: fromLd.venueName,
        city: fromLd.municipalityName,
        address: fromLd.addressLine,
        latitude: fromLd.lat,
        longitude: fromLd.lng,
        artists: fromLd.lineupArtistNames,
      });
    }
  }

  const nextData = extractNextDataJson(html);
  if (nextData) {
    candidates.push(...collectShotgunEventLikeObjects(nextData, 12));
  }

  let mapped: ShotgunRawEventFields | null = null;
  for (const raw of candidates) {
    mapped = mapShotgunRawEventObject(raw, options.listingCitySlug);
    if (mapped) break;
  }

  if (!mapped && options.fallback?.title && options.fallback.startDateIso) {
    mapped = mapShotgunRawEventObject(
      {
        slug: options.fallback.eventSlug,
        id: options.fallback.externalId,
        name: options.fallback.title,
        startTime: options.fallback.startDateIso,
        endTime: options.fallback.endDateIso,
        description: options.fallback.description,
        url: options.fallback.sourceUrl,
        imageUrl: options.fallback.imageUrl,
        venueName: options.fallback.venueName,
        city: options.fallback.municipalityName,
        latitude: options.fallback.lat,
        longitude: options.fallback.lng,
        artists: options.fallback.lineupArtistNames,
      },
      options.listingCitySlug
    );
  }

  if (!mapped) return null;

  const start = parseShotgunIsoDateTime(mapped.startDateIso);
  if (!start) return null;
  const end = parseShotgunIsoDateTime(mapped.endDateIso);

  const geo = normalizeShotgunMunicipality({
    municipalityName: mapped.municipalityName,
    stateUf: mapped.stateUf,
    listingCitySlug: options.listingCitySlug,
  });

  const lineupArtistNames = [
    ...mapped.lineupArtistNames,
    ...(options.fallback?.lineupArtistNames ?? []),
  ];

  return {
    raw: mapped,
    schedule: {
      date: start,
      endDate: end ?? undefined,
      timeTbd: shotgunTimeLikelyTbd(mapped.startDateIso, start),
    },
    municipalityName: geo.municipalityName,
    stateUf: geo.stateUf,
    citySlug: geo.citySlug,
    address: buildShotgunAddress({
      venueName: mapped.venueName,
      street: mapped.addressLine,
      municipalityName: geo.municipalityName,
      stateUf: geo.stateUf,
    }),
    lineupArtistNames,
  };
}