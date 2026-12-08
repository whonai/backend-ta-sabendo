import { isApiFootballFixtureIngestEligible } from '../src/services/motor-football/fixtureIngestEligibility';
import type { ApiFootballFixtureResponseItem } from '../src/services/motor-football/apiFootballTypes';

function baseFixture(overrides: Partial<ApiFootballFixtureResponseItem['fixture']> = {}): ApiFootballFixtureResponseItem {
  return {
    fixture: {
      id: 1,
      date: '2030-06-01T16:00:00-03:00',
      timestamp: 1900000000,
      status: { short: 'NS' },
      ...overrides,
    },
    league: { id: 71, name: 'Brasileirão', season: 2030 },
    teams: { home: { id: 1, name: 'EC Bahia' }, away: { id: 2, name: 'CRB' } },
  };
}

describe('isApiFootballFixtureIngestEligible', () => {
  it('rejeita jogos finalizados ou cancelados', () => {
    expect(isApiFootballFixtureIngestEligible(baseFixture({ status: { short: 'FT' } }))).toBe(
      false
    );
    expect(isApiFootballFixtureIngestEligible(baseFixture({ status: { short: 'CANC' } }))).toBe(
      false
    );
  });

  it('rejeita kickoff muito no passado', () => {
    const old = baseFixture({ date: '2020-01-01T16:00:00-03:00' });
    expect(isApiFootballFixtureIngestEligible(old, Date.parse('2030-01-01T00:00:00Z'))).toBe(false);
  });
});