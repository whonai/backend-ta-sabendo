import { describe, expect, it } from '@jest/globals';
import {
  parseArenaDetailScheduleFromHtmlText,
  parseArenaListingScheduleLine,
} from '../src/services/motor-arena-fontenova/arenaFontenovaDateParse';
import { classifyArenaFontenovaCategory } from '../src/services/motor-arena-fontenova/arenaFontenovaCategory';
import { parseArenaAgendaListingPage } from '../src/services/motor-arena-fontenova/parseArenaAgendaListingPage';
import { mapArenaFontenovaEventToEventDraft } from '../src/services/motor-arena-fontenova/mapArenaFontenovaEventToEventDoc';

const LISTING_SNIPPET = `
<div class="jet-listing-grid__item" data-post-id="5947">
  <img class="jet-listing-dynamic-image__img" src="https://www.arenafontenova.com.br/wp-content/uploads/2025/12/liniker.webp" />
  <div class="jet-listing-dynamic-field__content">18 dez  |  sex  -  17h00</div>
  <div class="jet-listing-dynamic-field__content">Liniker | Bye Bye Caju</div>
  <a class="elementor-button elementor-button-link" href="https://www.arenafontenova.com.br/agenda/liniker-bye-bye-caju/">
    <span class="elementor-button-text">Detalhes</span>
  </a>
  <a class="elementor-button elementor-button-link" href="https://www.eventim.com.br/event/foo" target="_blank">
    <span class="elementor-button-text">Comprar</span>
  </a>
</div>
`;

describe('motor-arena-fontenova', () => {
  it('parseArenaListingScheduleLine lê dia, mês e horário', () => {
    const ref = new Date('2026-12-01T12:00:00-03:00');
    const parsed = parseArenaListingScheduleLine('18 dez  |  sex  -  17h00', ref);
    expect(parsed).not.toBeNull();
    expect(parsed!.timeTbd).toBe(false);
    expect(parsed!.date.getFullYear()).toBe(2026);
    expect(parsed!.date.getMonth()).toBe(11);
    expect(parsed!.date.getDate()).toBe(18);
  });

  it('parseArenaDetailScheduleFromHtmlText lê data completa e horário', () => {
    const text =
      'Data: 06 de janeiro de 2026 (quarta-feira) Local: Arena Horário de abertura da casa: 19h';
    const parsed = parseArenaDetailScheduleFromHtmlText(text);
    expect(parsed).not.toBeNull();
    expect(parsed!.date.getMonth()).toBe(0);
    expect(parsed!.date.getDate()).toBe(6);
    expect(parsed!.timeTbd).toBe(false);
  });

  it('parseArenaAgendaListingPage extrai card da listagem', () => {
    const cards = parseArenaAgendaListingPage(LISTING_SNIPPET);
    expect(cards).toHaveLength(1);
    expect(cards[0]!.postId).toBe('5947');
    expect(cards[0]!.title).toBe('Liniker | Bye Bye Caju');
    expect(cards[0]!.ticketUrl).toContain('eventim');
  });

  it('classifyArenaFontenovaCategory mapeia jogos e shows', () => {
    expect(classifyArenaFontenovaCategory('jogos', 'Bahia x Vitória', '')).toBe('Esporte');
    expect(classifyArenaFontenovaCategory('shows', 'Shakira', '')).toBe('Shows & Festas');
  });

  it('mapArenaFontenovaEventToEventDraft segue contrato do app', () => {
    const when = new Date('2026-01-06T19:00:00-03:00');
    const mapped = mapArenaFontenovaEventToEventDraft(
      {
        externalId: '6746',
        title: 'Shakira',
        description: 'Show internacional na Arena.',
        date: when,
        timeTbd: false,
        sourceUrl: 'https://www.arenafontenova.com.br/agenda/shakira/',
        ticketUrl: 'https://feverup.com/m/847581',
        tipoEventoSlug: 'shows',
        isFree: false,
        priceText: 'Ingressos',
        imageUrl: 'https://www.arenafontenova.com.br/wp-content/uploads/2026/11/Shakira-Site.webp',
      },
      '2026-12-15T18:00:00.000Z'
    );
    expect(mapped.outcome).toBe('published');
    expect(mapped.draft.source).toBe('arena_fontenova');
    expect(mapped.draft.externalId).toBe('6746');
    expect(mapped.draft.citySlug).toBe('salvador-ba');
    expect(mapped.draft.venueName).toBe('Arena Fonte Nova');
    expect(mapped.draft.category).toBe('Shows & Festas');
    expect(mapped.draft.externalLink).toBe('https://feverup.com/m/847581');
    expect(mapped.draft.status).toBe('published');
  });
});