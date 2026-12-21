import type { GeoPrecision } from './ingestGeoValidation';

export type FlyerIaResolvedGeo = {
  lat: number;
  lng: number;
  geoPrecision: GeoPrecision;
  citySlug: string;
  location: { type: 'Point'; coordinates: [number, number] };
  resolvedAddress: string;
  venueId?: string;
  /** Nome oficial quando resolvido via busca web. */
  canonicalVenueName?: string;
};