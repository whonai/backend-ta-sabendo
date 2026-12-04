import { looksLikeMultiEventAgenda } from '../src/services/eventExtractor/agendaFlyerDetection';
import { parseAgendaEventsFromJson } from '../src/services/eventExtractor/geminiAgendaEventExtraction';

describe('looksLikeMultiEventAgenda', () => {
  it('detecta programação com vários horários', () => {
    const sample = `SALVADOR NÃO BRINCA SEXTA 04/12 2026
6h Alvorada Festiva
7h Salva de Clarins Pelourinho Gratuito
9h Missa Igreja Rosário
9h30 Mostra UFBA Cinema Gratuito
12h Apresentações Largo Pelourinho Gratuito`;
    expect(looksLikeMultiEventAgenda(sample)).toBe(true);
  });

  it('não marca flyer curto de um show só', () => {
    expect(looksLikeMultiEventAgenda('Show ao vivo hoje 21h Bar do Zé')).toBe(false);
  });
});

describe('parseAgendaEventsFromJson', () => {
  it('parseia array de eventos', () => {
    const raw = JSON.stringify({
      events: [
        {
          title: 'Procissão de Santa Bárbara',
          date: '2026-12-04',
          startTime: '09:00',
          venueName: 'Pelourinho',
        },
        {
          title: 'Mostra Territórios',
          date: '2026-12-04',
          startTime: '09:30',
          venueName: 'Cinema da UFBA',
        },
      ],
    });
    const events = parseAgendaEventsFromJson(raw);
    expect(events).toHaveLength(2);
    expect(events[0].startTime).toBe('09:00');
  });
});