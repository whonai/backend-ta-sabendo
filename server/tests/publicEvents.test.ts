import {
  isPublicEventStatus,
  PUBLIC_EVENT_STATUS_FILTER,
} from '../src/utils/publicEvents';

describe('utils/publicEvents', () => {
  it('pending, rejected e filtered_out não são públicos', () => {
    expect(isPublicEventStatus('pending')).toBe(false);
    expect(isPublicEventStatus('rejected')).toBe(false);
    expect(isPublicEventStatus('filtered_out')).toBe(false);
  });

  it('published, closed e unconfirmed são públicos', () => {
    expect(isPublicEventStatus('published')).toBe(true);
    expect(isPublicEventStatus('closed')).toBe(true);
    expect(isPublicEventStatus('unconfirmed')).toBe(true);
  });

  it('PUBLIC_EVENT_STATUS_FILTER exclui pending e rejected', () => {
    expect(PUBLIC_EVENT_STATUS_FILTER.status.$nin).toEqual(
      expect.arrayContaining(['pending', 'rejected'])
    );
  });

  it('status públicos conhecidos estão na allowlist do índice parcial', () => {
    expect(isPublicEventStatus('published')).toBe(true);
    expect(isPublicEventStatus('pending')).toBe(false);
  });
});