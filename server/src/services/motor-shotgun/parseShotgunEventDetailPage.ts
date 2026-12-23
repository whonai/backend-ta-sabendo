import { extractAttractionNamesFromEventTitleAndDescription } from '../../utils/extractAttractionNamesFromEventText';
import {
  collectJsonLdEvents,
  collectShotgunEventLikeObjects,
  extractJsonLdBlocks,
  extractNextDataJson,
  readArtistNamesFromUnknown,
} from './shotgunStructuredExtract';
import { mapShotgunRawEventObject, type ShotgunRawEventFields } from './shotgunRawEvent';
import { buildShotgunAddress, normalizeShotgunMunicipality } from './shotgunLocation';
import {
  parseShotgunDateTime,
  parseShotgunIsoDateTime,
  shotgunTimeLikelyTbd,
} from './shotgunDateParse';
import { extractShotgunEventDetailFromHtml } from './shotgunEventDetailHtmlExtract';
import { shotgunEventPageUrl } from './shotgunConstants';
import { shotgunExternalIdFromSlug } from './shotgunUrl';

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

function mergeArtistNames(...groups: string[][]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const group of groups) {
    for (const raw of group) {
      const name = raw.replace(/\s+/g, ' ').trim();
      if (!name) continue;
      const key = name.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(name);
    }
  }
  return out;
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

function candidateRawFromFields(fields: ShotgunRawEventFields): Record<string, unknown> {
  return {
    slug: fields.eventSlug,
    id: fields.externalId,
    name: fields.title,
    startTime: fields.startDateIso,
    endTime: fields.endDateIso,
    description: fields.description,
    url: fields.sourceUrl,
    imageUrl: fields.imageUrl,
    venueName: fields.venueName,
    city: fields.municipalityName,
    address: fields.addressLine,
    latitude: fields.lat,
    longitude: fields.lng,
    artists: fields.lineupArtistNames,
  };
}

function pickBestMappedCandidate(
  raws: Record<string, unknown>[],
  listingCitySlug: string
): ShotgunRawEventFields | null {
  let fallback: ShotgunRawEventFields | null = null;
  for (const raw of raws) {
    const mapped = mapShotgunRawEventObject(raw, listingCitySlug);
    if (!mapped) continue;
    if (!fallback) fallback = mapped;
    if (parseShotgunDateTime(mapped.startDateIso)) return mapped;
  }
  return fallback;
}

function buildMappedFromHtmlAndFallback(
  htmlExtract: ReturnType<typeof extractShotgunEventDetailFromHtml>,
  fallback: Partial<ShotgunRawEventFields> | undefined,
  displayScheduleText?: string
): ShotgunRawEventFields | null {
  const eventSlug = fallback?.eventSlug?.trim();
  const title = fallback?.title?.trim() ?? htmlExtract.title?.trim();
  if (!title) return null;

  const slugForUrl = eventSlug ?? title.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const externalId =
    fallback?.externalId?.trim() || shotgunExternalIdFromSlug(slugForUrl);

  const displayParsed = displayScheduleText
    ? parseShotgunDateTime(displayScheduleText)
  : null;

  const startDateIso =
    fallback?.startDateIso ??
    (displayParsed ? displayParsed.date.toISOString() : undefined);

  if (!startDateIso && !displayParsed) return null;

  return {
    externalId,
    eventSlug: slugForUrl,
    title,
    startDateIso: startDateIso ?? displayParsed!.date.toISOString(),
    endDateIso:
      fallback?.endDateIso ??
      (displayParsed?.endDate ? displayParsed.endDate.toISOString() : undefined),
    venueName: fallback?.venueName,
    municipalityName: fallback?.municipalityName,
    stateUf: fallback?.stateUf,
    citySlug: fallback?.citySlug,
    addressLine: fallback?.addressLine,
    lat: fallback?.lat ?? htmlExtract.lat,
    lng: fallback?.lng ?? htmlExtract.lng,
    imageUrl: fallback?.imageUrl ?? htmlExtract.imageUrl,
    sourceUrl: fallback?.sourceUrl ?? shotgunEventPageUrl(slugForUrl),
    description: fallback?.description ?? htmlExtract.description,
    priceText: fallback?.priceText,
    isFree: fallback?.isFree,
    lineupArtistNames: [],
  };
}

function resolveEventSchedule(
  mapped: ShotgunRawEventFields,
  htmlExtract: ReturnType<typeof extractShotgunEventDetailFromHtml>
): ShotgunParsedEventDetail['schedule'] | undefined {
  const candidates = [
    mapped.startDateIso,
    htmlExtract.scheduleText,
  ].filter((v): v is string => Boolean(v?.trim()));

  for (const token of candidates) {
    const parsed = parseShotgunDateTime(token);
    if (!parsed) continue;
    const end =
      parseShotgunIsoDateTime(mapped.endDateIso) ??
      parsed.endDate ??
      undefined;
    return {
      date: parsed.date,
      endDate: end,
      timeTbd: shotgunTimeLikelyTbd(parsed.label, parsed.date),
    };
  }
  return undefined;
}

export function parseShotgunEventDetailPage(
  html: string,
  options: {
    listingCitySlug: string;
    fallback?: Partial<ShotgunRawEventFields>;
  }
): ShotgunParsedEventDetail | null {
  const htmlExtract = extractShotgunEventDetailFromHtml(html);

  const structuredRaws: Record<string, unknown>[] = [];
  const jsonLdEvents = collectJsonLdEvents(extractJsonLdBlocks(html));
  for (const node of jsonLdEvents) {
    const fromLd = detailFromJsonLd(node, options.listingCitySlug);
    if (fromLd) structuredRaws.push(candidateRawFromFields(fromLd));
  }

  const nextData = extractNextDataJson(html);
  if (nextData) {
    structuredRaws.push(...collectShotgunEventLikeObjects(nextData, 12));
  }

  let mapped = pickBestMappedCandidate(structuredRaws, options.listingCitySlug);

  if (!mapped && options.fallback?.title) {
    mapped = buildMappedFromHtmlAndFallback(
      htmlExtract,
      options.fallback,
      htmlExtract.scheduleText
    );
  } else if (!mapped && htmlExtract.title && htmlExtract.scheduleText) {
    mapped = buildMappedFromHtmlAndFallback(htmlExtract, options.fallback, htmlExtract.scheduleText);
  }

  if (mapped) {
    if (mapped.lat == null && htmlExtract.lat != null) mapped = { ...mapped, lat: htmlExtract.lat };
    if (mapped.lng == null && htmlExtract.lng != null) mapped = { ...mapped, lng: htmlExtract.lng };
    if (!mapped.description?.trim() && htmlExtract.description?.trim()) {
      mapped = { ...mapped, description: htmlExtract.description.trim() };
    }
    if (!mapped.imageUrl?.trim() && htmlExtract.imageUrl?.trim()) {
      mapped = { ...mapped, imageUrl: htmlExtract.imageUrl.trim() };
    }
    const startFromHtml = htmlExtract.scheduleText
      ? parseShotgunDateTime(htmlExtract.scheduleText)
      : null;
    const structuredStart = parseShotgunDateTime(mapped.startDateIso);
    if (!structuredStart && startFromHtml) {
      mapped = {
        ...mapped,
        startDateIso: startFromHtml.date.toISOString(),
        endDateIso:
          mapped.endDateIso ??
          (startFromHtml.endDate ? startFromHtml.endDate.toISOString() : undefined),
      };
    }
  }

  if (!mapped) return null;

  const schedule = resolveEventSchedule(mapped, htmlExtract);
  if (!schedule) return null;

  const geo = normalizeShotgunMunicipality({
    municipalityName: mapped.municipalityName,
    stateUf: mapped.stateUf,
    listingCitySlug: options.listingCitySlug,
  });

  const title = mapped.title;
  const description = (mapped.description ?? '').trim();
  const lineupArtistNames = mergeArtistNames(
    mapped.lineupArtistNames,
    htmlExtract.lineupArtistNames,
    options.fallback?.lineupArtistNames ?? [],
    extractAttractionNamesFromEventTitleAndDescription(title, description)
  );

  return {
    raw: { ...mapped, lineupArtistNames },
    schedule,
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