import assert from 'node:assert/strict';
import test from 'node:test';
import type { NormalizedSymplaEvent } from './types.js';
import { rejectSymplaEventForTargetCity } from './symplaEventQuality.js';

const base = (overrides: Partial<NormalizedSymplaEvent>): NormalizedSymplaEvent => ({
  external_id: '1',
  source: 'sympla',
  title: 'Evento',
  start_date: '2025-12-20T22:00:00-03:00',
  end_date: null,
  venue_name: 'Teatro',
  address: 'Rua das Flores, 100',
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
  city_slug: 'salvador-ba',
  ...overrides,
});

test('rejectSymplaEventForTargetCity confia na vitrine quando cidade do evento é incerta', () => {
  assert.equal(
    rejectSymplaEventForTargetCity(
      base({ listing_city_name: null, listing_state_code: null, address: 'Av. Paralela, 1234' }),
      'salvador-ba',
      { fromCityListing: true }
    ),
    null
  );
});

test('rejectSymplaEventForTargetCity confia na vitrine em link Bileto sem cidade no endereço', () => {
  assert.equal(
    rejectSymplaEventForTargetCity(
      base({
        ticket_url: 'https://bileto.sympla.com.br/event/126867',
        listing_city_name: null,
        listing_state_code: null,
        address: 'Shopping da Bahia',
        venue_name: 'Espaço Cultural',
      }),
      'salvador-ba',
      { fromCityListing: true }
    ),
    null
  );
});

test('rejectSymplaEventForTargetCity aceita festival Bileto pelo título na vitrine de Salvador', () => {
  assert.equal(
    rejectSymplaEventForTargetCity(
      base({
        title: 'Festival de Verão de Salvador 2027',
        ticket_url: 'https://bileto.sympla.com.br/event/999',
        listing_city_name: 'São Paulo',
        listing_state_code: 'SP',
        venue_name: 'Arena Festival',
        address: 'Arena Festival',
      }),
      'salvador-ba',
      { fromCityListing: true }
    ),
    null
  );
});

test('rejectSymplaEventForTargetCity rejeita endereço com outra cidade explícita', () => {
  assert.equal(
    rejectSymplaEventForTargetCity(
      base({ address: 'Centro, Feira de Santana - BA' }),
      'salvador-ba'
    ),
    'wrong_city'
  );
});

test('rejectSymplaEventForTargetCity mantém city_unconfirmed fora do contexto da vitrine', () => {
  assert.equal(
    rejectSymplaEventForTargetCity(
      base({ city_slug: 'recife-pe', address: 'Av. Paralela, 1234' }),
      'salvador-ba'
    ),
    'city_unconfirmed'
  );
});

test('rejectSymplaEventForTargetCity rejeita online mesmo vindo da vitrine', () => {
  assert.equal(
    rejectSymplaEventForTargetCity(base({ is_online: true }), 'salvador-ba'),
    'city_unconfirmed'
  );
});