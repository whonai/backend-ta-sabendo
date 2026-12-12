import { shouldInferFlyerMunicipalityWithGrounding } from '../src/services/eventExtractor/flyerLocationGroundingPolicy';

describe('shouldInferFlyerMunicipalityWithGrounding', () => {
  it('não aciona quando cidade já existe', () => {
    expect(
      shouldInferFlyerMunicipalityWithGrounding({
        city: 'Salvador',
        state: 'BA',
        venueName: 'Pelourinho',
        suggestedAddress: '',
        neighborhood: '',
        isOnline: false,
      }).eligible
    ).toBe(false);
  });

  it('aciona com logradouro sem município', () => {
    const r = shouldInferFlyerMunicipalityWithGrounding({
      city: '',
      state: 'BA',
      venueName: 'Bar',
      suggestedAddress: 'Rua das Flores, 120',
      neighborhood: '',
      isOnline: false,
    });
    expect(r.eligible).toBe(true);
    expect(r.reason).toBe('logradouro_sem_municipio');
  });

  it('não aciona sem pistas de local', () => {
    expect(
      shouldInferFlyerMunicipalityWithGrounding({
        city: '',
        state: 'BA',
        venueName: 'Local a confirmar',
        suggestedAddress: '',
        neighborhood: '',
        isOnline: false,
      }).eligible
    ).toBe(false);
  });
});