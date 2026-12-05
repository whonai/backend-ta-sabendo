import assert from 'node:assert/strict';
import test from 'node:test';
import type { NormalizedSymplaEvent } from './types.js';
import { classifySymplaListingEvent, mergeSymplaListingEventIntoCatalog } from './symplaListingIngest.js';

const base = (overrides: Partial<NormalizedSymplaEvent>): NormalizedSymplaEvent => ({
  external_id: '1',
  source: 'sympla',
  title: 'Festa',
  start_date: '2025-12-20T22:00:00-03:00',
  end_date: null,
  venue_name: 'Local',
  address: 'Rua Exemplo 10',
  latitude: null,
  longitude: null,
  coordinates: null,
  image_url: null,
  is_free: false,
  is_online: false,
  sympla_category: 'Festas e Shows',
  app_category: 'festas_shows',
  ticket_url: 'https://www.sympla.com.br/evento/x/1',
  scraped_at: '2025-12-05T00:00:00.000Z',
  city_slug: 'feira-de-santana-ba',
  ...overrides,
});

test('classifySymplaListingEvent descarta workshop na listagem', () => {
  const v = classifySymplaListingEvent(base({ title: 'Workshop de vendas' }));
  assert.equal(v.action, 'reject');
});

test('mergeSymplaListingEventIntoCatalog marca id rejeitado', () => {
  const byId = new Map<string, NormalizedSymplaEvent>();
  const rejected = new Set<string>();
  mergeSymplaListingEventIntoCatalog(
    base({ external_id: '99', title: 'Culto da Igreja' }),
    byId,
    rejected
  );
  assert.equal(rejected.has('99'), true);
  assert.equal(byId.has('99'), false);
});