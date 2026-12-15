import {
  buildEngagementListFilter,
  parseEngagementPeriod,
} from '../src/services/adminEngagementQuery';

describe('adminEngagementQuery', () => {
  it('parseEngagementPeriod default upcoming', () => {
    expect(parseEngagementPeriod(undefined)).toBe('upcoming');
    expect(parseEngagementPeriod('past')).toBe('past');
    expect(parseEngagementPeriod('all')).toBe('all');
  });

  it('buildEngagementListFilter exige contagem de engajamento e corta upcoming por data', () => {
    const filter = buildEngagementListFilter('upcoming', '');
    expect(filter).toEqual({
      $and: [
        { $or: [{ goingCount: { $gt: 0 } }, { interestedCount: { $gt: 0 } }] },
        { date: { $gte: expect.any(String) } },
      ],
    });
  });

  it('buildEngagementListFilter aplica busca no título e local', () => {
    const filter = buildEngagementListFilter('all', 'SESC');
    const and = filter.$and as Record<string, unknown>[];
    const searchClause = and[and.length - 1] as { $or: { title: RegExp }[] };
    expect(searchClause.$or[0].title.test('show no SESC')).toBe(true);
  });
});

describe('conversão salvos → confirmados (regra documentada)', () => {
  it('taxa = pares com going entre pares com interested; sem salvos → null', () => {
    const interestedPairs = 10;
    const convertedPairs = 4;
    const rate =
      interestedPairs > 0
        ? Math.min(100, Math.round((convertedPairs / interestedPairs) * 1000) / 10)
        : null;
    expect(rate).toBe(40);

    const goingOnlyInflated =
      interestedPairs > 0
        ? Math.min(100, Math.round((15 / interestedPairs) * 1000) / 10)
        : null;
    expect(goingOnlyInflated).toBe(100);
  });
});