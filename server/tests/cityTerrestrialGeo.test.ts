import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { isCoordOnCityTerrestrialLand } from '../src/services/geo/cityTerrestrialGeo';

describe('isCoordOnCityTerrestrialLand', () => {
  it('aceita Pelourinho (Salvador)', () => {
    assert.equal(isCoordOnCityTerrestrialLand('salvador-ba', -12.9714, -38.5014), true);
  });

  it('rejeita ponto típico na baía (leste)', () => {
    assert.equal(isCoordOnCityTerrestrialLand('salvador-ba', -12.88, -38.28), false);
  });

  it('aceita centro de Feira', () => {
    assert.equal(isCoordOnCityTerrestrialLand('feira-de-santana-ba', -12.2664, -38.9663), true);
  });
});