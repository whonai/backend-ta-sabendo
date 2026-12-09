import { decideFlyerExtractionMode } from '../src/services/eventExtractor/flyerExtractionMode';
import { parseAgendaEventsFromJson } from '../src/services/eventExtractor/geminiAgendaEventExtraction';

describe('decideFlyerExtractionMode', () => {
  it('poster de um show → single_event', () => {
    const d = decideFlyerExtractionMode(
      'FORRÓ DO ZÉ — SÁBADO 21h\nBar do Mário | Couvert R$ 20\nAbertura 20h Show 21h'
    );
    expect(d.mode).toBe('single_event');
  });

  it('uma hora só → single_event', () => {
    const d = decideFlyerExtractionMode('Live pagode hoje às 22h no quintal');
    expect(d.mode).toBe('single_event');
    expect(['single_time_slot', 'text_too_short_for_agenda']).toContain(d.reason);
  });

  it('programação com vários horários → multi_agenda', () => {
    const sample = `SALVADOR NÃO BRINCA SEXTA 04/12 2026
6h Alvorada Festiva
7h Salva de Clarins Pelourinho Gratuito
9h Missa Igreja Rosário
9h30 Mostra UFBA Cinema Gratuito
12h Apresentações Largo Pelourinho Gratuito`;
    const d = decideFlyerExtractionMode(sample);
    expect(d.mode).toBe('multi_agenda');
  });

  it('dois horários abertura+show → single_event', () => {
    const d = decideFlyerExtractionMode(
      'Sexta no Galleria\nAbertura das portas 19h\nShow da banda XYZ 20h30\nIngresso R$ 40'
    );
    expect(d.mode).toBe('single_event');
    expect(d.reason).toBe('single_show_poster');
  });
});

describe('parseAgendaEventsFromJson', () => {
  it('aceita um único evento no JSON', () => {
    const raw = JSON.stringify({
      events: [{ title: 'Forró na Praça', date: '2026-12-10', startTime: '21:00', venueName: 'Praça' }],
    });
    expect(parseAgendaEventsFromJson(raw)).toHaveLength(1);
  });

  it('normaliza artists no JSON da agenda', () => {
    const raw = JSON.stringify({
      events: [
        {
          title: 'Show no Pelourinho',
          date: '2026-12-10',
          artists: ['DJ ZÉ DA ZONA', 'BANDA EXEMPLO'],
        },
      ],
    });
    const [event] = parseAgendaEventsFromJson(raw);
    expect(event.artists).toEqual(['DJ Zé da Zona', 'Banda Exemplo']);
  });
});