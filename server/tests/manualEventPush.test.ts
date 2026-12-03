import { MANUAL_EVENT_PUSH_BLOCKED_STATUSES } from '../src/constants/manualEventPush';

describe('manual event push eligibility', () => {
  it('bloqueia fila, rejeitado e encerrado', () => {
    expect(MANUAL_EVENT_PUSH_BLOCKED_STATUSES.has('pending')).toBe(true);
    expect(MANUAL_EVENT_PUSH_BLOCKED_STATUSES.has('rejected')).toBe(true);
    expect(MANUAL_EVENT_PUSH_BLOCKED_STATUSES.has('closed')).toBe(true);
    expect(MANUAL_EVENT_PUSH_BLOCKED_STATUSES.has('published')).toBe(false);
  });
});