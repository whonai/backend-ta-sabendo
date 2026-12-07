import {
  engagementCountsFromDoc,
  countFieldForParticipationKind,
} from '../src/services/eventEngagementCounters';

describe('eventEngagementCounters', () => {
  it('normaliza contagens ausentes como zero', () => {
    expect(engagementCountsFromDoc({})).toEqual({
      confirmationsCount: 0,
      goingCount: 0,
      interestedCount: 0,
      currentAttendees: 0,
      disputesCount: 0,
    });
  });

  it('mapeia kind going para goingCount', () => {
    expect(countFieldForParticipationKind('going')).toBe('goingCount');
  });
});