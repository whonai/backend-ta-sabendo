import type { AppEvent } from '../src/types';
import { deriveEventStatusFromEngagement } from '../src/services/eventEngagement';

const baseEvent = {
  id: 'evt_test',
  status: 'unconfirmed',
} as AppEvent;

const zeroCounts = {
  confirmationsCount: 0,
  goingCount: 0,
  interestedCount: 0,
  currentAttendees: 0,
  disputesCount: 0,
};

test('deriveEventStatusFromEngagement preserva pending na fila de curadoria', () => {
  const status = deriveEventStatusFromEngagement(
    { ...baseEvent, status: 'pending' },
    zeroCounts
  );
  expect(status).toBe('pending');
});

test('deriveEventStatusFromEngagement preserva published e rejected', () => {
  expect(
    deriveEventStatusFromEngagement({ ...baseEvent, status: 'published' }, zeroCounts)
  ).toBe('published');
  expect(
    deriveEventStatusFromEngagement({ ...baseEvent, status: 'rejected' }, zeroCounts)
  ).toBe('rejected');
});

test('deriveEventStatusFromEngagement sem confirmações mantém unconfirmed', () => {
  expect(deriveEventStatusFromEngagement(baseEvent, zeroCounts)).toBe('unconfirmed');
});