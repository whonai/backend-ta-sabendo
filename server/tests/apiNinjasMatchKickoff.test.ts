import {
  isBahiaEarlyMorningClock,
  resolveApiNinjasMatchKickoff,
} from '../src/services/motor-football/apiNinjasMatchKickoff';
import { mapApiNinjasMatchToFixture } from '../src/services/motor-football/apiNinjasSoccerClient';
import { mapFixtureToEventDraft } from '../src/services/motor-football/mapFixtureToEventDoc';

const BASE_MATCH = {
  game_id: 'brasileirao-test',
  league: 'brasileirao',
  season: 2026,
  date: '2026-12-13',
  status: 'scheduled',
  home_team: { name: 'EC Bahia' },
  away_team: { name: 'CR Flamengo' },
  venue: { name: 'Arena Fonte Nova', city: 'Salvador' },
};

describe('resolveApiNinjasMatchKickoff', () => {
  it('cenário A: start_time ausente → meio-dia local e timeTbd', () => {
    const kickoff = resolveApiNinjasMatchKickoff({ date: '2026-12-13', start_time: null });
    expect(kickoff.timeTbd).toBe(true);
    expect(kickoff.startIso).toBe('2026-12-13T15:00:00.000Z');
  });

  it('cenário B: placeholder T11:00:00Z (08:00 Bahia) → data do jogo e timeTbd', () => {
    const kickoff = resolveApiNinjasMatchKickoff({
      date: '2026-12-13',
      start_time: '2026-12-13T11:00:00Z',
    });
    expect(kickoff.timeTbd).toBe(true);
    expect(kickoff.startIso).toBe('2026-12-13T15:00:00.000Z');
  });

  it('cenário B: T00:00:00Z como placeholder CBF', () => {
    const kickoff = resolveApiNinjasMatchKickoff({
      date: '2026-12-13',
      start_time: '2026-12-13T00:00:00Z',
    });
    expect(kickoff.timeTbd).toBe(true);
    expect(kickoff.startIso).toBe('2026-12-13T15:00:00.000Z');
  });

  it('cenário C: horário oficial ≥ 10:00 local mantém ISO UTC', () => {
    const kickoff = resolveApiNinjasMatchKickoff({
      date: '2026-12-13',
      start_time: '2026-12-08T22:00:00Z',
    });
    expect(kickoff.timeTbd).toBe(false);
    expect(kickoff.startIso).toBe('2026-12-08T22:00:00Z');
  });

  it('isBahiaEarlyMorningClock detecta 00:00–09:59', () => {
    expect(isBahiaEarlyMorningClock('08:00')).toBe(true);
    expect(isBahiaEarlyMorningClock('09:59')).toBe(true);
    expect(isBahiaEarlyMorningClock('10:00')).toBe(false);
  });
});

describe('mapApiNinjasMatchToFixture + mapFixtureToEventDraft', () => {
  it('propaga timeTbd no draft do evento', () => {
    const fixture = mapApiNinjasMatchToFixture(
      { ...BASE_MATCH, start_time: null },
      71,
      'Brasileirão Série A'
    );
    expect(fixture.timeTbd).toBe(true);
    const mapped = mapFixtureToEventDraft(fixture, new Date().toISOString());
    expect(mapped.outcome).toBe('published');
    expect(mapped.draft.timeTbd).toBe(true);
    expect(mapped.draft.date).toBe('2026-12-13');
  });

  it('timeTbd false quando horário oficial', () => {
    const fixture = mapApiNinjasMatchToFixture(
      { ...BASE_MATCH, start_time: '2026-12-13T22:00:00Z' },
      71,
      'Brasileirão Série A'
    );
    expect(fixture.timeTbd).toBe(false);
    const mapped = mapFixtureToEventDraft(fixture, new Date().toISOString());
    expect(mapped.draft.timeTbd).toBe(false);
  });
});