import assert from 'node:assert/strict';
import test from 'node:test';
import {
  classifySymplaPartyTitle,
  eventOverlapsDateWindow,
  eventStartWithinListingWeekWindow,
  eventWithinListingWeekWindow,
  filterSymplaEvent,
  resolveSymplaCollectFilterMode,
} from './symplaCollectFilter.js';
import type { NormalizedSymplaEvent } from './types.js';

const base = (overrides: Partial<NormalizedSymplaEvent>): NormalizedSymplaEvent => ({
  external_id: '1',
  source: 'sympla',
  title: 'Festa',
  start_date: '2025-12-20T22:00:00-03:00',
  end_date: null,
  venue_name: 'Local',
  address: 'Rua Exemplo 10, Feira de Santana, BA',
  latitude: -12.25,
  longitude: -38.96,
  coordinates: [-38.96, -12.25],
  image_url: null,
  is_free: false,
  is_online: false,
  sympla_category: 'Festas e Shows',
  app_category: 'shows',
  ticket_url: 'https://www.sympla.com.br/evento/x/1',
  scraped_at: '2025-12-05T00:00:00.000Z',
  city_slug: 'feira-de-santana-ba',
  ...overrides,
});

test('sem filtro aceita qualquer evento', () => {
  const mode = {
    filterByDate: false,
    filterPartyOnly: false,
    window: { fromYmd: '2025-12-05', toYmd: '2025-12-31' },
  };
  const v = filterSymplaEvent(base({ title: 'Treinamento X' }), mode);
  assert.equal(v.accept, true);
});

test('com filtro festa rejeita treinamento', () => {
  const mode = {
    filterByDate: true,
    filterPartyOnly: true,
    window: { fromYmd: '2025-12-05', toYmd: '2025-12-31' },
  };
  const v = filterSymplaEvent(base({ title: 'Treinamento em planejamento estratégico' }), mode);
  assert.equal(v.accept, false);
});

test('rejeita data fora da janela', () => {
  const window = { fromYmd: '2025-12-05', toYmd: '2025-12-31' };
  assert.equal(
    eventOverlapsDateWindow('2026-01-10T20:00:00-03:00', null, window),
    false
  );
});

test('classify party keywords', () => {
  assert.equal(classifySymplaPartyTitle('Feira Fest Car Oficial').accept, true);
  assert.equal(classifySymplaPartyTitle('VI Jornada TDAH').accept, false);
});

test('eventStartWithinListingWeekWindow aceita início dentro de 7 dias', () => {
  const window = { fromYmd: '2025-12-05', toYmd: '2025-12-12' };
  assert.equal(eventStartWithinListingWeekWindow('2025-12-05T08:00:00-03:00', window), true);
  assert.equal(eventStartWithinListingWeekWindow('2025-12-12T23:30:00-03:00', window), true);
  assert.equal(eventStartWithinListingWeekWindow('2025-12-04T23:00:00-03:00', window), false);
  assert.equal(eventStartWithinListingWeekWindow('2025-12-13T00:30:00-03:00', window), false);
});

test('eventWithinListingWeekWindow aceita evento em andamento com início anterior a hoje', () => {
  const window = { fromYmd: '2025-12-23', toYmd: '2026-01-06' };
  assert.equal(
    eventWithinListingWeekWindow(
      '2025-12-22T10:00:00-03:00',
      '2025-12-27T23:59:00-03:00',
      window
    ),
    true
  );
  assert.equal(
    eventWithinListingWeekWindow(
      '2025-12-10T10:00:00-03:00',
      '2025-12-15T23:59:00-03:00',
      window
    ),
    false
  );
});

test('env legado SYMPPLA_* quando SYMPLA_* ausente', () => {
  const mode = resolveSymplaCollectFilterMode({
    SYMPPLA_FILTER_DATE: '1',
    SYMPPLA_FILTER_FROM: '2025-06-01',
    SYMPPLA_FILTER_TO: '2025-06-30',
  });
  assert.equal(mode.filterByDate, true);
  assert.equal(mode.window.fromYmd, '2025-06-01');
  assert.equal(mode.window.toYmd, '2025-06-30');

  const canonicalWins = resolveSymplaCollectFilterMode({
    SYMPLA_FILTER_FROM: '2025-07-01',
    SYMPPLA_FILTER_FROM: '2025-06-01',
  });
  assert.equal(canonicalWins.window.fromYmd, '2025-07-01');
});