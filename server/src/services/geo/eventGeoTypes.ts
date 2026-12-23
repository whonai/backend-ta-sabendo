import type { GeoPrecision } from './ingestGeoValidation';

export type EventGeoStatus = 'verified' | 'fallback_center' | 'needs_review';

export type FlyerGeoConfidence = 'high' | 'medium' | 'low';

export type FlyerLocationCandidate = {
  venue?: string;
  neighborhood?: string;
  reference?: string;
  city?: string;
  queryNormalizada: string;
  geoConfidence: FlyerGeoConfidence;
};

export type EventGeoResolution = {
  lat: number | null;
  lng: number | null;
  geoPrecision: GeoPrecision;
  geoStatus: EventGeoStatus;
  citySlug: string;
  resolvedAddress: string;
  mapPinVisible: boolean;
};