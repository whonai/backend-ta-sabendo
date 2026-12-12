import {
  buildSportMatchContextFields,
  normalizeFootballRoundLabel,
  parseFbfHomeCompetitionLabel,
  readSportMatchContextFromEventDoc,
} from '../src/services/motor-football/sportMatchContext';
import {
  extractFbfGamesFromHomeHtml,
  parseFbfHomeCompetitionLabelFromCardText,
} from '../src/services/motor-football/fbfBaianoScraper';
import { mapFixtureToEventDraft } from '../src/services/motor-football/mapFixtureToEventDoc';

describe('sportMatchContext', () => {
  it('normaliza rodada da API Ninjas', () => {
    expect(normalizeFootballRoundLabel('Regular Season - 12')).toBe('Rodada 12');
    expect(normalizeFootballRoundLabel('semi-finals')).toBe('Semifinal');
  });

  it('parseFbfHomeCompetitionLabel separa competição e Sub-20', () => {
    expect(parseFbfHomeCompetitionLabel('Baianão Feminino 2026 - Sub-20')).toEqual({
      competition: 'Baianão Feminino 2026',
      modalityNote: 'Sub-20',
    });
  });

  it('buildSportMatchContextFields combina competição e modalidade', () => {
    const fields = buildSportMatchContextFields({
      competitionName: 'Baianão Feminino 2026',
      extraModalityTexts: ['Sub-20'],
    });
    expect(fields.sportCompetition).toBe('Baianão Feminino 2026');
    expect(fields.sportMatchNote).toContain('Sub-20');
    expect(fields.sportMatchNote).toContain('Feminino');
  });

  it('readSportMatchContextFromEventDoc usa legado apiFootball*', () => {
    expect(
      readSportMatchContextFromEventDoc({
        apiFootballLeagueName: 'Copa do Brasil',
        apiFootballRound: 'Quarter-finals',
      })
    ).toEqual({
      sportCompetition: 'Copa do Brasil',
      sportMatchNote: 'Quartas de final',
    });
  });

  it('extractFbfGamesFromHomeHtml lê rótulo do card', () => {
    const html = `
      <div class="grid-item">
        <div class="data-hora-card-jogo">
          <span class="text-bold">Baianão Feminino 2026 - Sub-20<br/>12/12/2026</span>
        </div>
        <div class="detalhe-do-jogo">
          <a href="https://www.fbf.org.br/jogo/detalhes/12740">DETALHES</a>
        </div>
      </div>
    `;
    expect(extractFbfGamesFromHomeHtml(html)).toEqual([
      { gameId: 12740, homeCompetitionLabel: 'Baianão Feminino 2026 - Sub-20' },
    ]);
    expect(parseFbfHomeCompetitionLabelFromCardText('Baianão Feminino 2026 - Sub-20\n12/12/2026')).toBe(
      'Baianão Feminino 2026 - Sub-20'
    );
  });

  it('mapFixtureToEventDraft persiste sportCompetition para FBF enriquecido', () => {
    const mapped = mapFixtureToEventDraft(
      {
        fixture: {
          id: 12740,
          date: '2026-12-12T18:00:00-03:00',
          timestamp: 0,
          venue: { name: 'Arena Fonte Nova', city: 'Salvador' },
        },
        league: {
          id: 606,
          name: 'Baianão Feminino 2026 - Sub-20',
          season: 2026,
        },
        teams: {
          home: { id: 1, name: 'Bahia' },
          away: { id: 2, name: 'Redenção' },
        },
      },
      new Date().toISOString()
    );
    expect(mapped.outcome).toBe('published');
    expect(mapped.draft.sportCompetition).toBe('Baianão Feminino 2026');
    expect(String(mapped.draft.sportMatchNote || '')).toMatch(/Sub-20/);
  });
});