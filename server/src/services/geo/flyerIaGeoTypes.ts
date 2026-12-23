import type { GeoPrecision } from './ingestGeoValidation';
import type { EventGeoStatus } from './eventGeoTypes';

export type FlyerIaResolvedGeo = {
  lat: number;
  lng: number;
  geoPrecision: GeoPrecision;
  citySlug: string;
  location: { type: 'Point'; coordinates: [number, number] };
  resolvedAddress: string;
  geoStatus?: EventGeoStatus;
  mapPinVisible?: boolean;
  venueId?: string;
  /** Nome oficial quando resolvido via busca web. */
  canonicalVenueName?: string;
};