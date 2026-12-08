import { mapApiNinjasMatchToFixture } from '../src/services/motor-football/apiNinjasSoccerClient';
import { mapEspnEventToFixture } from '../src/services/motor-football/espnSoccerClient';
import {
  mapFbfGameToFixture,
  parseFbfGameDetailHtml,
} from '../src/services/motor-football/fbfBaianoScraper';
import { stableNumericFixtureId } from '../src/services/motor-football/footballFixtureId';
import { mapFixtureToEventDraft } from '../src/services/motor-football/mapFixtureToEventDoc';

describe('football free providers', () => {
  it('stableNumericFixtureId é determinístico', () => {
    expect(stableNumericFixtureId('ninjas:a-b-1')).toBe(stableNumericFixtureId('ninjas:a-b-1'));
    expect(stableNumericFixtureId('ninjas:a-b-1')).not.toBe(stableNumericFixtureId('ninjas:a-b-2'));
  });

  it('mapApiNinjasMatchToFixture preserva campos para mapFixtureToEventDoc', () => {
    const fixture = mapApiNinjasMatchToFixture(
      {
        game_id: 'brasileirao-20261208-bah-fla',
        league: 'brasileirao',
        season: 2026,
        date: '2026-12-08',
        start_time: '2026-12-08T22:00:00Z',
        status: 'scheduled',
        home_team: { name: 'EC Bahia' },
        away_team: { name: 'CR Flamengo' },
        venue: { name: 'Arena Fonte Nova', city: 'Salvador' },
      },
      71,
      'Brasileirão Série A'
    );
    expect(fixture.league.id).toBe(71);
    expect(fixture.teams.home.name).toBe('EC Bahia');
    expect(fixture.fixture.status?.short).toBe('NS');
    expect(fixture.fixture.venue?.name).toContain('Fonte');
  });

  it('mapEspnEventToFixture lê competidores e estádio', () => {
    const fixture = mapEspnEventToFixture(
      {
        id: '401860064',
        date: '2026-12-08T22:00Z',
        status: { type: { state: 'pre', completed: false } },
        competitions: [
          {
            venue: { fullName: 'Arena Fonte Nova', address: { city: 'Salvador' } },
            competitors: [
              { homeAway: 'home', team: { displayName: 'EC Bahia' } },
              { homeAway: 'away', team: { displayName: 'CR Flamengo' } },
            ],
          },
        ],
      },
      71,
      'Brasileirão Série A',
      2026
    );
    expect(fixture.fixture.id).toBe(401860064);
    expect(fixture.teams.away.name).toBe('CR Flamengo');
  });

  it('parseFbfGameDetailHtml extrai times data e estádio', () => {
    const html = `
      <h6 class="detail-soccer">
        <i class="fa-solid fa-location-pin"></i> Galdino Leite (Vila Canária)
        <i class="fa-regular fa-calendar"></i> 09/12/2026
        <i class="fa-regular fa-clock"></i> 15:00
      </h6>
      <strong class="team-name-left">Bahia</strong>
      <strong class="team-name-right">FSA EC</strong>
    `;
    const parsed = parseFbfGameDetailHtml(html, 12748);
    expect(parsed).toMatchObject({
      fbfGameId: 12748,
      homeTeam: 'Bahia',
      awayTeam: 'FSA EC',
      dateYmd: '2026-12-09',
      timeHm: '15:00',
    });
    const fixture = mapFbfGameToFixture(parsed!, 606, 'Campeonato Baiano', 2026);
    expect(fixture.league.id).toBe(606);
    expect(fixture.fixture.date).toContain('2026-12-09');
    expect(fixture.fixture.venue?.city).toBe('Feira de Santana');

    const mapped = mapFixtureToEventDraft(fixture, new Date().toISOString());
    expect(mapped.outcome).toBe('published');
  });
});