import {
  ADMIN_EVENT_REVIEW_QUEUE_STATUSES,
  buildAdminReviewQueueFilter,
} from '../src/services/events/adminReviewQueueFilter';

describe('buildAdminReviewQueueFilter', () => {
  it('inclui pending e pending_location', () => {
    expect(ADMIN_EVENT_REVIEW_QUEUE_STATUSES).toEqual(['pending', 'pending_location']);
    expect(buildAdminReviewQueueFilter()).toEqual({
      status: { $in: ['pending', 'pending_location'] },
    });
  });

  it('preserva filtro opcional de source', () => {
    expect(buildAdminReviewQueueFilter({ source: 'instagram' })).toEqual({
      status: { $in: ['pending', 'pending_location'] },
      source: 'instagram',
    });
  });
});