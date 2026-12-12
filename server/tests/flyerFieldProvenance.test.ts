import {
  flyerFieldProvenanceForAdmin,
  sanitizeFlyerFieldProvenance,
} from '../src/services/eventExtractor/flyerFieldProvenance';

describe('flyerFieldProvenance', () => {
  it('normaliza e expõe linhas para admin', () => {
    const stored = sanitizeFlyerFieldProvenance({
      date: { source: 'inferred', literalHint: 'essa sexta', note: 'Calculado na extração' },
      startTime: { source: 'absent', note: 'Não legível no cartaz' },
    });
    expect(stored?.date?.source).toBe('inferred');
    const rows = flyerFieldProvenanceForAdmin(stored);
    expect(rows.some((r) => r.field === 'date' && r.sourceLabel === 'Inferido')).toBe(true);
    expect(rows.some((r) => r.field === 'startTime' && r.source === 'absent')).toBe(true);
  });

  it('documentos antigos sem campo retornam vazio', () => {
    expect(flyerFieldProvenanceForAdmin(undefined)).toEqual([]);
    expect(flyerFieldProvenanceForAdmin(null)).toEqual([]);
  });
});