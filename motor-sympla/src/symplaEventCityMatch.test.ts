import assert from 'node:assert/strict';
import test from 'node:test';
import type { NormalizedSymplaEvent } from './types.js';
import { symplaEventTargetCityStatus } from './symplaEventCityMatch.js';

const base = (overrides: Partial<NormalizedSymplaEvent>): NormalizedSymplaEvent => ({
  external_id: '1',
  source: 'sympla',
  title: 'Evento',
  start_date: '2025-12-20T22:00:00-03:00',
  end_date: null,
  venue_name: 'Local',
  address: null,
  latitude: null,
  longitude: null,
  coordinates: null,
  image_url: null,
  is_free: false,
  is_online: false,
  sympla_category: null,
  app_category: 'shows',
  ticket_url: 'https://www.sympla.com.br/evento/x/1',
  scraped_at: '2025-12-05T00:00:00.000Z',
  city_slug: 'feira-de-santana-ba',
  ...overrides,
});

test('symplaEventTargetCityStatus confirma via listing_city_name', () => {
  assert.equal(
    symplaEventTargetCityStatus(
      base({ listing_city_name: 'Feira de Santana', listing_state_code: 'BA' }),
      'feira-de-santana-ba'
    ),
    'confirmed'
  );
});

test('symplaEventTargetCityStatus detecta mismatch', () => {
  assert.equal(
    symplaEventTargetCityStatus(
      base({ listing_city_name: 'Salvador', listing_state_code: 'BA' }),
      'feira-de-santana-ba'
    ),
    'mismatch'
  );
});

test('symplaEventTargetCityStatus na vitrine confia no título com município alvo', () => {
  assert.equal(
    symplaEventTargetCityStatus(
      base({
        title: 'Festival de Verão de Salvador 2027',
        listing_city_name: 'São Paulo',
        listing_state_code: 'SP',
        address: 'Arena Festival',
        venue_name: 'Arena Festival',
      }),
      'salvador-ba',
      { fromCityListing: true }
    ),
    'confirmed'
  );
});

test('symplaEventTargetCityStatus na vitrine mantém mismatch com cidade explícita no endereço', () => {
  assert.equal(
    symplaEventTargetCityStatus(
      base({ address: 'Centro, Feira de Santana - BA' }),
      'salvador-ba',
      { fromCityListing: true }
    ),
    'mismatch'
  );
});

test('symplaEventTargetCityStatus na vitrine fica unknown sem sinal de outra cidade', () => {
  assert.equal(
    symplaEventTargetCityStatus(
      base({
        ticket_url: 'https://bileto.sympla.com.br/event/126867',
        address: 'Arena Festival',
        venue_name: 'Arena Festival',
      }),
      'salvador-ba',
      { fromCityListing: true }
    ),
    'unknown'
  );
});