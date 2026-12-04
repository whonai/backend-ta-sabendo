import {
  canRevertEventToPending,
  REVERT_TO_PENDING_FROM_STATUSES,
} from '../src/services/eventRevertToPending';

describe('eventRevertToPending', () => {
  it('permite rejected e published', () => {
    expect(REVERT_TO_PENDING_FROM_STATUSES.has('rejected')).toBe(true);
    expect(REVERT_TO_PENDING_FROM_STATUSES.has('published')).toBe(true);
    expect(canRevertEventToPending('rejected')).toBe(true);
    expect(canRevertEventToPending('published')).toBe(true);
  });

  it('bloqueia pending e closed', () => {
    expect(canRevertEventToPending('pending')).toBe(false);
    expect(canRevertEventToPending('closed')).toBe(false);
  });
});