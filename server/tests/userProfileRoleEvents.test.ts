import type { AppEvent } from '../src/types';
import { filterEventsForUserProfileRoles } from '../src/services/events/userProfileRoleEvents';

describe('userProfileRoleEvents', () => {
  it('mantém só eventos com going ou interested', () => {
    const events = [
      { id: 'a', hasUserRsvpGoing: true },
      { id: 'b', hasUserRsvpInterested: true },
      { id: 'c' },
      { id: 'd', hasUserRsvpGoing: false, hasUserRsvpInterested: false },
    ] as AppEvent[];

    const filtered = filterEventsForUserProfileRoles(events);
    expect(filtered.map((e) => e.id)).toEqual(['a', 'b']);
  });
});