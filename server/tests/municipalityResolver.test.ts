import {
  ensureMunicipalityOnRecord,
  resolveMunicipalityByCoordinates,
} from '../src/services/geo/municipalityResolver';

describe('municipalityResolver', () => {
  it('resolve Salvador pelas coordenadas do centro', () => {
    const fields = resolveMunicipalityByCoordinates({ lat: -12.9718, lng: -38.5011 });
    expect(fields.municipalityName).toBe('Salvador');
    expect(fields.municipalityUf).toBe('BA');
    expect(fields.municipalityIbgeId).toBe('2927408');
  });

  it('preenche registro sem municipality explícito', () => {
    const record: Record<string, unknown> = {
      coordinates: { lat: -12.2664, lng: -38.9663 },
    };
    const fields = ensureMunicipalityOnRecord(record);
    expect(fields?.municipalityName).toBe('Feira de Santana');
    expect(record.municipalityIbgeId).toBe('2910800');
  });
});