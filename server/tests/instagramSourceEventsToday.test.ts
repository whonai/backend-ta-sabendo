import { formatYmdInBahia } from '../src/utils/eventSchedule';

describe('instagramSourceEventsToday (day filter)', () => {
  it('formatYmdInBahia produz prefixo comparável com ISO', () => {
    const ymd = formatYmdInBahia(new Date('2026-12-04T15:00:00-03:00'));
    expect(ymd).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect('2026-12-04T18:00:00.000Z'.startsWith(ymd) || ymd === '2026-12-04').toBe(true);
  });
});