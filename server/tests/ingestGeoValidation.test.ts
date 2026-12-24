import {
  cityGeoTargetFromSlug,
  isCoordWithinCityRadius,
  isDegenerateGeoCoordinate,
  isMapPublishableEventCoordinate,
  isPlausibleEventCoordinate,
  validateGeocodeForCityTarget,
} from '../src/services/geo/ingestGeoValidation';

describe('ingestGeoValidation', () => {
  it('aceita ponto dentro de 45 km de Feira', () => {
    const target = cityGeoTargetFromSlug('feira-de-santana-ba');
    expect(isCoordWithinCityRadius(-12.25, -38.97, target)).toBe(true);
  });

  it('rejeita coordenada nula / [0,0]', () => {
    expect(isDegenerateGeoCoordinate(0, 0)).toBe(true);
    expect(isPlausibleEventCoordinate(0, 0, 'feira-de-santana-ba')).toBe(false);
  });

  it('rejeita pin na baía de Salvador mesmo dentro do raio urbano', () => {
    expect(isPlausibleEventCoordinate(-12.88, -38.28, 'salvador-ba')).toBe(true);
    expect(isMapPublishableEventCoordinate(-12.88, -38.28, 'salvador-ba')).toBe(false);
    expect(isMapPublishableEventCoordinate(-12.9714, -38.5014, 'salvador-ba')).toBe(true);
  });

  it('rejeita ponto fora do estado alvo', () => {
    const target = cityGeoTargetFromSlug('feira-de-santana-ba');
    expect(
      validateGeocodeForCityTarget(-22.9, -43.2, target, {
        state: 'Rio de Janeiro',
        'ISO3166-2-lvl4': 'BR-RJ',
      })
    ).toBe(false);
  });
});