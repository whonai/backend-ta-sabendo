import { coordsFromRawDocument, toAppEvent } from '../src/mappers';
import type { AppEvent } from '../src/types';

describe('coordsFromRawDocument', () => {
  it('usa raw.coordinates quando presente (sem raw.location)', () => {
    const coords = coordsFromRawDocument({
      coordinates: { lat: -12.25, lng: -38.96 },
    });
    expect(coords).toEqual({ lat: -12.25, lng: -38.96 });
  });

  it('prefere raw.coordinates sobre location GeoJSON', () => {
    const coords = coordsFromRawDocument({
      coordinates: { lat: 1, lng: 2 },
      location: { type: 'Point', coordinates: [99, 88] },
    });
    expect(coords).toEqual({ lat: 1, lng: 2 });
  });

  it('cai para location.coordinates [lng, lat]', () => {
    const coords = coordsFromRawDocument({
      location: { type: 'Point', coordinates: [-38.96, -12.25] },
    });
    expect(coords).toEqual({ lat: -12.25, lng: -38.96 });
  });

  it('retorna undefined sem geo válida', () => {
    expect(coordsFromRawDocument({})).toBeUndefined();
    expect(coordsFromRawDocument({ coordinates: { lat: NaN, lng: 1 } })).toBeUndefined();
  });
});

describe('toAppEvent coords legado', () => {
  it('expõe lat/lng finitos para doc só com coordinates', () => {
    const ev = toAppEvent({
      id: 'evt-1',
      title: 'Show',
      coordinates: { lat: -12.2, lng: -38.9 },
      date: '2026-12-10',
      startTime: '21:00',
      status: 'published',
    });
    expect(ev.coordinates.lat).toBe(-12.2);
    expect(ev.coordinates.lng).toBe(-38.9);
    expect(Number.isFinite(ev.coordinates.lat)).toBe(true);
  });
});