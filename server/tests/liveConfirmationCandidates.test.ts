import {
  buildLiveConfirmationCandidatesMongoFilter,
  parseLiveConfirmationCandidatesQuery,
} from '../src/services/events/liveConfirmationCandidates';

describe('liveConfirmationCandidates', () => {
  it('parseia page e limit com teto', () => {
    const parsed = parseLiveConfirmationCandidatesQuery({ page: '2', limit: '999' });
    expect(parsed.page).toBe(2);
    expect(parsed.limit).toBe(50);
    expect(parsed.skip).toBe(50);
  });

  it('filtro Mongo restringe startDate à janela de 3h e exclui curadoria', () => {
    const now = new Date('2026-09-04T22:30:00-03:00');
    const filter = buildLiveConfirmationCandidatesMongoFilter(now);
    expect(filter.id).toEqual({ $nin: expect.any(Array) });
    expect(filter.$or).toHaveLength(2);
    const startDateBranch = (filter.$or as Record<string, unknown>[])[0];
    expect(startDateBranch.startDate).toEqual({
      $gte: new Date(now.getTime() - 3 * 60 * 60 * 1000),
      $lte: now,
    });
  });
});