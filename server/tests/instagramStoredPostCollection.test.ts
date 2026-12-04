import { formatYmdInBahia } from '../src/utils/eventSchedule';

describe('instagramStoredPostCollection (regra do dia)', () => {
  it('dayYmd de Bahia é o critério de “coleta de hoje”', () => {
    const ymd = formatYmdInBahia(new Date('2026-12-04T10:00:00-03:00'));
    expect('2026-12-04T22:00:00.000Z'.startsWith(ymd) || ymd === '2026-12-04').toBe(true);
  });
});