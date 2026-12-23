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