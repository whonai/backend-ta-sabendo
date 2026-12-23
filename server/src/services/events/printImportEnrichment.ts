import type { GeminiFlyerExtractedFields } from '../eventExtractor/flyerIaExtractedFields';
import { applyFeiraKnownVenueHints } from '../geo/feiraKnownVenues';
import {
  buildFlyerIaResolvedGeoFromVenue,
  flyerExtractIndicatesExplicitDistinctLocation,
  resolveFlyerIaGeo,
  type FlyerIaResolvedGeo,
} from '../geo/flyerIaGeocode';
import VenueModel from '../../models/venue';
import { lookupVenueByName } from '../geo/resolveVenueByName';
import { lookupValidatedVenueLocation } from '../geo/flyerValidatedLocationService';
import { addDaysToYmd, formatYmdInBahia, isValidYmd } from '../../utils/eventSchedule';
import { PUBLIC_EVENTS_TAB_HORIZON_DAYS } from './publicEventsListPagination';
import { isFlyerNamedOpenSpaceVenue } from '../eventExtractor/flyerNamedOpenSpaceVenue';
import { inferFlyerMunicipalityWithGrounding } from '../eventExtractor/flyerLocationGrounding';
import { isTrustedFlyerExtractedDate } from './flyerTrustedEventDate';

export type PrintImportEnrichedRow = {
  extracted: GeminiFlyerExtractedFields;
  geo: FlyerIaResolvedGeo & { found: boolean; resolvedAddress: string };
  venueId?: string;
  incompleteFields: string[];
  inferredFields: string[];
  address: string;
};

function geoToRow(geo: FlyerIaResolvedGeo, found: boolean): PrintImportEnrichedRow['geo'] {
  return {
    ...geo,
    found,
    resolvedAddress: geo.resolvedAddress,
  };
}

/** Data além da aba pública (+45d) — evento segue como pending incompleto ou pode ser descartado na ingestão. */
export function isDateBeyondPublicListHorizon(ymd: string): boolean {
  if (!isValidYmd(ymd)) return false;
  const today = formatYmdInBahia();
  if (ymd < today) return false;
  const maxYmd = addDaysToYmd(today, PUBLIC_EVENTS_TAB_HORIZON_DAYS);
  return ymd > maxYmd;
}

function buildIncompleteAndInferred(input: {
  extracted: GeminiFlyerExtractedFields;
  address: string;
  geoFound: boolean;
  geoPrecision?: string;
  venueFromDb: boolean;
  dateInferred: boolean;
  dateInPast: boolean;
  titleInferred: boolean;
}): { incompleteFields: string[]; inferredFields: string[] } {
  const incomplete: string[] = [];
  const inferred: string[] = [];

  if (input.titleInferred) {
    incomplete.push('title');
    inferred.push('title');
  }

  const trustedDate = isTrustedFlyerExtractedDate({
    dateYmd: input.extracted.date,
    geminiConfidence: input.extracted.confidence,
    dateInPast: input.dateInPast,
  });

  if (!isValidYmd(input.extracted.date)) {
    incomplete.push('date');
  } else if (input.dateInPast) {
    incomplete.push('date');
    inferred.push('date');
  } else if (trustedDate) {
    if (input.dateInferred) {
      inferred.push('date');
    }
  } else if (input.dateInferred) {
    incomplete.push('date');
    inferred.push('date');
  } else if (isDateBeyondPublicListHorizon(input.extracted.date)) {
    incomplete.push('date');
    inferred.push('date');
  }

  const venue = input.extracted.venueName.trim();
  const cityConfirmed = Boolean(input.extracted.city?.trim());
  const openSpaceVenue = isFlyerNamedOpenSpaceVenue(venue);

  if (!venue || /^local a confirmar$/i.test(venue)) {
    incomplete.push('venueName');
  }

  const address = input.address.trim();
  if (!input.extracted.isOnline && address.length < 4 && !(openSpaceVenue && cityConfirmed)) {
    incomplete.push('address');
  }

  if (input.venueFromDb) {
    inferred.push('venueId', 'address', 'neighborhood', 'coordinates');
  }

  if (!input.extracted.isOnline) {
    const openSpaceGeoOk =
      openSpaceVenue &&
      cityConfirmed &&
      venue.length >= 10 &&
      input.geoFound;

    if (!input.geoFound) {
      incomplete.push('coordinates');
    } else if (openSpaceGeoOk) {
      if (
        input.geoPrecision === 'approximate' ||
        input.geoPrecision === 'city_center' ||
        input.geoPrecision === 'neighborhood'
      ) {
        inferred.push('coordinates');
      }
    } else if (input.geoPrecision === 'neighborhood' || input.geoPrecision === 'city_center') {
      incomplete.push('coordinates');
      inferred.push('coordinates');
    } else if (input.geoPrecision === 'approximate') {
      inferred.push('coordinates');
    }
  }

  if (!input.extracted.city?.trim()) {
    incomplete.push('municipalityName');
  }

  return {
    incompleteFields: [...new Set(incomplete)],
    inferredFields: [...new Set(inferred)],
  };
}

export async function enrichPrintExtractedEvent(
  extracted: GeminiFlyerExtractedFields,
  options?: { dateInferred?: boolean; dateInPast?: boolean; linkedVenueId?: string }
): Promise<PrintImportEnrichedRow> {
  let draft = { ...extracted };
  const dateInferred = Boolean(options?.dateInferred ?? extracted.dateInferred);
  const dateInPast = Boolean(options?.dateInPast ?? extracted.dateInPast);
  const titleInferred = Boolean(extracted.titleInferred);

  const feiraHints = applyFeiraKnownVenueHints({
    venueName: draft.venueName,
    neighborhood: draft.neighborhood,
    municipalityName: draft.city,
  });
  draft.venueName = feiraHints.venueName || draft.venueName;
  draft.neighborhood = feiraHints.neighborhood || draft.neighborhood;

  if (!draft.isOnline && !draft.city?.trim()) {
    try {
      const grounded = await inferFlyerMunicipalityWithGrounding({
        venueName: draft.venueName,
        suggestedAddress: draft.suggestedAddress,
        neighborhood: draft.neighborhood,
        stateHint: draft.state,
        cityHint: draft.city,
      });
      if (grounded) {
        // eslint-disable-next-line no-console
        console.log(
          `[FlyerEnrich] grounding cidade=${grounded.city} UF=${grounded.state} venue=${draft.venueName.slice(0, 48)}`
        );
        draft.city = grounded.city;
        draft.state = grounded.state;
        if (!draft.neighborhood?.trim() && grounded.neighborhood) {
          draft.neighborhood = grounded.neighborhood;
        }
        draft.fieldProvenance = {
          ...(draft.fieldProvenance || {}),
          cityState: {
            source: 'inferred',
            note: 'Município via Google Search grounding',
          },
        };
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      // eslint-disable-next-line no-console
      console.warn(`[FlyerEnrich] grounding falhou: ${msg.slice(0, 120)}`);
    }
  }

  let venueId: string | undefined;
  let address = draft.suggestedAddress.trim();
  let venueFromDb = false;

  if (!draft.isOnline) {
    const validatedMatch = await lookupValidatedVenueLocation({
      venueName: draft.venueName,
      municipalityName: draft.city,
    });
    if (validatedMatch) {
      venueFromDb = true;
      venueId = validatedMatch.venueId;
      draft.venueName = validatedMatch.canonicalName;
      if (validatedMatch.address) address = validatedMatch.address;
      if (validatedMatch.neighborhood) draft.neighborhood = validatedMatch.neighborhood;
      if (validatedMatch.municipalityName) draft.city = validatedMatch.municipalityName;
      if (validatedMatch.municipalityUf) draft.state = validatedMatch.municipalityUf;

      const geo = geoToRow(
        {
          lat: validatedMatch.lat,
          lng: validatedMatch.lng,
          geoPrecision: 'exact',
          citySlug: '',
          location: {
            type: 'Point',
            coordinates: [validatedMatch.lng, validatedMatch.lat],
          },
          resolvedAddress: address || validatedMatch.address,
        },
        true
      );

      const flags = buildIncompleteAndInferred({
        extracted: draft,
        address,
        geoFound: true,
        geoPrecision: 'exact',
        venueFromDb,
        dateInferred,
        dateInPast,
        titleInferred,
      });

      return {
        extracted: draft,
        geo,
        venueId,
        address,
        ...flags,
      };
    }

    const venueMatch = await lookupVenueByName(draft.venueName, draft.city);
    if (venueMatch) {
      venueFromDb = true;
      venueId = venueMatch.id;
      draft.venueName = venueMatch.name;
      if (venueMatch.address) address = venueMatch.address;
      if (venueMatch.neighborhood) draft.neighborhood = venueMatch.neighborhood;

      const geo = geoToRow(
        {
          lat: venueMatch.lat,
          lng: venueMatch.lng,
          geoPrecision: 'exact',
          citySlug: '',
          location: {
            type: 'Point',
            coordinates: [venueMatch.lng, venueMatch.lat],
          },
          resolvedAddress: address || venueMatch.address,
        },
        true
      );

      const flags = buildIncompleteAndInferred({
        extracted: draft,
        address,
        geoFound: true,
        geoPrecision: 'exact',
        venueFromDb,
        dateInferred,
        dateInPast,
        titleInferred,
      });

      return {
        extracted: draft,
        geo,
        venueId,
        address,
        ...flags,
      };
    }
  }

  if (draft.isOnline) {
    const flags = buildIncompleteAndInferred({
      extracted: draft,
      address: 'Evento online',
      geoFound: false,
      venueFromDb: false,
      dateInferred,
      dateInPast,
      titleInferred,
    });
    return {
      extracted: draft,
      geo: geoToRow(
        {
          lat: -12.2575,
          lng: -38.9668,
          geoPrecision: 'pending',
          citySlug: '',
          location: { type: 'Point', coordinates: [-38.9668, -12.2575] },
          resolvedAddress: 'Evento online',
        },
        false
      ),
      address: 'Evento online',
      ...flags,
    };
  }

  const linkedVenueId = String(options?.linkedVenueId || '').trim();
  if (linkedVenueId) {
    const linkedVenue = (await VenueModel.findOne({ id: linkedVenueId }).lean()) as
      | Record<string, unknown>
      | null;
    if (
      linkedVenue &&
      !flyerExtractIndicatesExplicitDistinctLocation(draft, linkedVenue)
    ) {
      const fromVenue = buildFlyerIaResolvedGeoFromVenue(linkedVenue);
      if (fromVenue) {
        venueId = linkedVenueId;
        venueFromDb = true;
        draft.venueName = String(linkedVenue.name || draft.venueName);
        if (!draft.neighborhood?.trim() && linkedVenue.neighborhood) {
          draft.neighborhood = String(linkedVenue.neighborhood);
        }
        if (!address && linkedVenue.address) {
          address = String(linkedVenue.address);
        }
        if (linkedVenue.municipalityName) {
          draft.city = String(linkedVenue.municipalityName);
        }
        if (linkedVenue.municipalityUf) {
          draft.state = String(linkedVenue.municipalityUf);
        }

        const flags = buildIncompleteAndInferred({
          extracted: draft,
          address,
          geoFound: true,
          geoPrecision: 'exact',
          venueFromDb,
          dateInferred,
          dateInPast,
          titleInferred,
        });

        return {
          extracted: draft,
          geo: geoToRow(fromVenue, true),
          venueId,
          address,
          ...flags,
        };
      }
    }
  }

  const resolvedGeo = await resolveFlyerIaGeo(
    {
      suggestedAddress: draft.suggestedAddress,
      venueName: draft.venueName,
      neighborhood: draft.neighborhood,
      city: draft.city || '',
      state: draft.state || 'BA',
      locationCandidates: draft.locationCandidates,
    },
    { enableWebSearchVenueFallback: true }
  );

  if (resolvedGeo.venueId) {
    venueId = resolvedGeo.venueId;
    venueFromDb = true;
  }
  if (resolvedGeo.canonicalVenueName?.trim()) {
    draft.venueName = resolvedGeo.canonicalVenueName.trim();
  }

  const extraInferred: string[] = [];
  if (!address && resolvedGeo.resolvedAddress) {
    address = resolvedGeo.resolvedAddress;
    if (!draft.suggestedAddress) {
      extraInferred.push('address');
    }
  }

  const geoFound =
    resolvedGeo.mapPinVisible !== false &&
    resolvedGeo.geoStatus !== 'needs_review' &&
    resolvedGeo.lat != null &&
    resolvedGeo.lng != null;

  const flags = buildIncompleteAndInferred({
    extracted: draft,
    address,
    geoFound,
    geoPrecision: resolvedGeo.geoPrecision,
    venueFromDb,
    dateInferred,
    dateInPast,
    titleInferred,
  });

  return {
    extracted: draft,
    geo: geoToRow(resolvedGeo, geoFound),
    venueId,
    address,
    incompleteFields: flags.incompleteFields,
    inferredFields: [...new Set([...flags.inferredFields, ...extraInferred])],
  };
}