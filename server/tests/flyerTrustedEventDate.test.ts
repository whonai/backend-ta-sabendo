import { isTrustedFlyerExtractedDate } from '../src/services/events/flyerTrustedEventDate';
import { isFlyerNamedOpenSpaceVenue } from '../src/services/eventExtractor/flyerNamedOpenSpaceVenue';
import { addDaysToYmd, formatYmdInBahia } from '../src/utils/eventSchedule';

describe('isTrustedFlyerExtractedDate', () => {
  const future = addDaysToYmd(formatYmdInBahia(), 5);

  it('confia em data futura válida com confiança alta (ex.: cabeçalho de seção)', () => {
    expect(
      isTrustedFlyerExtractedDate({
        dateYmd: future,
        geminiConfidence: 'high',
        dateInPast: false,
      })
    ).toBe(true);
  });

  it('não confia sem confiança alta', () => {
    expect(
      isTrustedFlyerExtractedDate({
        dateYmd: future,
        geminiConfidence: 'medium',
      })
    ).toBe(false);
  });
});

describe('isFlyerNamedOpenSpaceVenue', () => {
  it('reconhece largo nomeado em Salvador', () => {
    expect(isFlyerNamedOpenSpaceVenue('Largo do Santo Antônio Além do Carmo')).toBe(true);
  });

  it('rejeita rótulos genéricos', () => {
    expect(isFlyerNamedOpenSpaceVenue('Local a confirmar')).toBe(false);
  });
});