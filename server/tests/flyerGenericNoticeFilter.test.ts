import { isFlyerGenericNonEventRow } from '../src/services/eventExtractor/flyerGenericNoticeFilter';
import type { GeminiFlyerExtractedFields } from '../src/services/eventExtractor/flyerIaExtractedFields';

function row(partial: Partial<GeminiFlyerExtractedFields>): GeminiFlyerExtractedFields {
  return {
    title: 'Texto',
    artists: [],
    category: 'shows',
    date: '',
    startTime: '20:00',
    venueName: 'Online',
    neighborhood: '',
    city: '',
    state: 'BA',
    suggestedAddress: '',
    isOnline: true,
    price: '',
    isFree: false,
    ...partial,
  };
}

describe('isFlyerGenericNonEventRow', () => {
  it('detecta aviso de assinatura com confiança baixa', () => {
    expect(
      isFlyerGenericNonEventRow(
        row({
          confidence: 'low',
          title: 'Seja um apoiador — link na bio',
          reviewReason: 'Aviso genérico sem evento',
        })
      )
    ).toBe(true);
  });

  it('não descarta evento com confiança alta', () => {
    expect(
      isFlyerGenericNonEventRow(
        row({
          confidence: 'high',
          title: 'Samba de Roda',
          date: '2026-12-20',
        })
      )
    ).toBe(false);
  });
});