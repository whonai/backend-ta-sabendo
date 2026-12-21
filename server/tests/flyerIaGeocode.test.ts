import {
  buildFlyerIaGeocodeCascade,
  buildFlyerIaResolvedGeoFromVenue,
  flyerExtractIndicatesExplicitDistinctLocation,
} from '../src/services/geo/flyerIaGeocode';

describe('buildFlyerIaGeocodeCascade', () => {
  it('prioriza suggestedAddress antes de venue e bairro', () => {
    const steps = buildFlyerIaGeocodeCascade({
      suggestedAddress: 'Parque do Queimado, Salvador',
      venueName: 'Parque do Queimado',
      neighborhood: 'Liberdade',
      city: 'Salvador',
      state: 'BA',
    });
    expect(steps[0]?.query).toContain('Parque do Queimado, Salvador');
    expect(steps[0]?.precision).toBe('exact');
    expect(steps.some((s) => s.precision === 'neighborhood')).toBe(true);
  });

  it('monta geo exact a partir do venue vinculado', () => {
    const geo = buildFlyerIaResolvedGeoFromVenue({
      name: 'Bar do Zé',
      address: 'Rua A, 10',
      neighborhood: 'Centro',
      municipalityName: 'Feira de Santana',
      municipalityUf: 'BA',
      coordinates: { lat: -12.25, lng: -38.96 },
    });
    expect(geo?.geoPrecision).toBe('exact');
    expect(geo?.lat).toBe(-12.25);
    expect(geo?.resolvedAddress).toContain('Rua A');
  });

  it('detecta endereço explícito diferente do venue Radar', () => {
    const linked = { name: 'Bar do Zé' };
    expect(
      flyerExtractIndicatesExplicitDistinctLocation(
        { suggestedAddress: 'Av. Getúlio Vargas, 100', venueName: 'Bar do Zé' },
        linked
      )
    ).toBe(true);
    expect(
      flyerExtractIndicatesExplicitDistinctLocation(
        { venueName: 'Bar do Zé' },
        linked
      )
    ).toBe(false);
    expect(
      flyerExtractIndicatesExplicitDistinctLocation(
        { venueName: 'Casa de Shows XPTO' },
        linked
      )
    ).toBe(true);
  });

  it('inclui fallback de bairro quando não há endereço sugerido', () => {
    const steps = buildFlyerIaGeocodeCascade({
      venueName: 'Concha Acústica',
      neighborhood: 'UFBA',
      city: 'Salvador',
      state: 'BA',
    });
    expect(steps.some((s) => s.query.includes('UFBA'))).toBe(true);
    expect(steps.find((s) => s.precision === 'neighborhood')?.query).toMatch(/UFBA.*Brazil/);
  });
});