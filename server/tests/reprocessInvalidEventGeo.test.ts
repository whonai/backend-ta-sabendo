import {
  isEventGeoReprocessCandidate,
} from '../src/services/events/reprocessInvalidEventGeo';

describe('reprocessInvalidEventGeo', () => {
  it('marca [0,0] e geoPrecision pending como candidatos', () => {
    expect(
      isEventGeoReprocessCandidate({
        citySlug: 'feira-de-santana-ba',
        coordinates: { lat: 0, lng: 0 },
        location: { type: 'Point', coordinates: [0, 0] },
        geoPrecision: 'exact',
      })
    ).toBe(true);

    expect(
      isEventGeoReprocessCandidate({
        citySlug: 'feira-de-santana-ba',
        geoPrecision: 'pending',
        coordinates: { lat: Number.NaN, lng: Number.NaN },
      })
    ).toBe(true);
  });

  it('aceita pin válido em Feira', () => {
    expect(
      isEventGeoReprocessCandidate({
        citySlug: 'feira-de-santana-ba',
        coordinates: { lat: -12.2542, lng: -38.9611 },
        location: { type: 'Point', coordinates: [-38.9611, -12.2542] },
        geoPrecision: 'exact',
      })
    ).toBe(false);
  });

  it('marca pin na baía de Salvador como candidato', () => {
    expect(
      isEventGeoReprocessCandidate({
        citySlug: 'salvador-ba',
        municipalityName: 'Salvador',
        coordinates: { lat: -12.88, lng: -38.28 },
        location: { type: 'Point', coordinates: [-38.28, -12.88] },
        geoPrecision: 'exact',
      })
    ).toBe(true);
  });
});