import { propagateFlyerSessionDates } from '../src/services/eventExtractor/flyerSessionDatePropagation';
import type { GeminiFlyerExtractedFields } from '../src/services/eventExtractor/flyerIaExtractedFields';
import { addDaysToYmd, formatYmdInBahia } from '../src/utils/eventSchedule';

function row(partial: Partial<GeminiFlyerExtractedFields>): GeminiFlyerExtractedFields {
  return {
    title: 'Show',
    artists: ['Banda'],
    category: 'shows',
    date: '',
    startTime: '20:00',
    venueName: 'Bar',
    neighborhood: '',
    city: 'Feira de Santana',
    state: 'BA',
    suggestedAddress: '',
    isOnline: false,
    price: '',
    isFree: false,
    ...partial,
  };
}

describe('propagateFlyerSessionDates', () => {
  it('herda data do quadro anterior na sequência', () => {
    const anchor = addDaysToYmd(formatYmdInBahia(), 3);
    const out = propagateFlyerSessionDates([
      row({ date: anchor, title: 'Dia 1' }),
      row({ title: 'Continuação sem data no print' }),
    ]);
    expect(out[1]!.date).toBe(anchor);
    expect(out[1]!.dateInferred).toBe(true);
  });
});