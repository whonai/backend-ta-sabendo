import assert from 'node:assert/strict';
import test from 'node:test';
import {
  haversineKm,
  isCoordWithinCityRadius,
  cityGeoTargetFromSlug,
  validateGeocodeForCityTarget,
} from './ingestGeoValidation.js';

test('haversineKm distância zero no mesmo ponto', () => {
  assert.equal(haversineKm(-12.97, -38.5, -12.97, -38.5), 0);
});

test('Salvador centro aceita Alto do Andu (~15 km)', () => {
  const target = cityGeoTargetFromSlug('salvador-ba');
  assert.equal(
    isCoordWithinCityRadius(-12.9388, -38.4139, target),
    true
  );
});

test('Salvador rejeita coordenada em São Paulo', () => {
  const target = cityGeoTargetFromSlug('salvador-ba');
  assert.equal(
    validateGeocodeForCityTarget(-23.55, -46.63, target, {
      state: 'São Paulo',
      'ISO3166-2-lvl4': 'BR-SP',
    }),
    false
  );
});