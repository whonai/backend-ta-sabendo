import {
  CITY_CENTER_COORDS,
  venueEligibleForInstagramMonitoring,
  venueRecordHasMapReadyLocation,
} from '../src/services/geo/venueMapLocationPolicy';

describe('venueMapLocationPolicy', () => {
  it('rejeita endereço só municipal e coords do centro', () => {
    expect(
      venueRecordHasMapReadyLocation({
        id: 'x',
        address: 'Feira de Santana, BA',
        coordinates: CITY_CENTER_COORDS,
      })
    ).toBe(false);
  });

  it('aceita cadastro admin com CEP e endereço na rua', () => {
    expect(
      venueEligibleForInstagramMonitoring({
        id: 'venue_new',
        source: 'admin',
        postalCode: '44090330',
        municipalityIbgeId: '2910800',
        name: 'Varandinha',
        address: 'Av. Fraga Maia, 1420',
        coordinates: { lat: -12.2384, lng: -38.9556 },
      })
    ).toBe(true);
  });

  it('rejeita venue sem CEP mesmo com coords ok', () => {
    expect(
      venueEligibleForInstagramMonitoring({
        id: 'osm_1',
        source: 'osm',
        address: 'Rua X, 10',
        municipalityIbgeId: '2910800',
        name: 'Local',
        coordinates: { lat: -12.2384, lng: -38.9556 },
      })
    ).toBe(false);
  });
});