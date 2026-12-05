import { buildFlyerIaGeocodeCascade } from '../src/services/geo/flyerIaGeocode';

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