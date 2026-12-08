import { attachPublicListScheduleFields } from '../src/services/motor-football/apiFootballIngestSchedule';

describe('attachPublicListScheduleFields', () => {
  it('preenche date e startTime a partir de startDate', () => {
    const doc: Record<string, unknown> = {
      startDate: new Date('2030-03-15T16:30:00-03:00'),
    };
    attachPublicListScheduleFields(doc);
    expect(doc.date).toBe('2030-03-15');
    expect(doc.startTime).toMatch(/^\d{2}:\d{2}$/);
  });
});