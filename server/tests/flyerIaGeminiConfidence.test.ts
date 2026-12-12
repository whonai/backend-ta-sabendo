import {
  mapGeminiConfiancaExtracao,
  normalizeFlyerReviewReason,
} from '../src/services/eventExtractor/flyerIaGeminiConfidence';

describe('flyerIaGeminiConfidence', () => {
  it('mapeia ALTA/MEDIA/BAIXA para high/medium/low', () => {
    expect(mapGeminiConfiancaExtracao('ALTA')).toBe('high');
    expect(mapGeminiConfiancaExtracao('MEDIA')).toBe('medium');
    expect(mapGeminiConfiancaExtracao('BAIXA')).toBe('low');
  });

  it('normaliza motivo de revisão', () => {
    expect(normalizeFlyerReviewReason('  Dados completos e claros ')).toBe(
      'Dados completos e claros'
    );
  });
});