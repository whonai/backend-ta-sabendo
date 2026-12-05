import assert from 'node:assert/strict';
import test from 'node:test';
import type { NormalizedSymplaEvent } from './types.js';
import { classifySymplaListingEvent, mergeSymplaListingEventIntoCatalog } from './symplaListingIngest.js';

const ingestOpts = { dateWindow: { fromYmd: '2025-12-05', toYmd: '2025-12-12' } };

const base = (overrides: Partial<NormalizedSymplaEvent>): NormalizedSymplaEvent => ({
  external_id: '1',
  source: 'sympla',
  title: 'Festa',
  start_date: '2025-12-07T22:00:00-03:00',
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

test('classifySymplaListingEvent coloca workshop em quarentena', () => {
  const v = classifySymplaListingEvent(base({ title: 'Workshop de vendas' }), ingestOpts);
  assert.equal(v.action, 'quarantine');
  if (v.action === 'quarantine') assert.match(v.filterReason, /^blacklist:/);
});

test('classifySymplaListingEvent descarta data fora da semana', () => {
  const v = classifySymplaListingEvent(
    base({ start_date: '2026-03-01T20:00:00-03:00' }),
    ingestOpts
  );
  assert.equal(v.action, 'reject');
  if (v.action === 'reject') assert.equal(v.reason, 'out_of_date_window');
});

test('mergeSymplaListingEventIntoCatalog registra quarentena para culto', () => {
  const byId = new Map<string, NormalizedSymplaEvent>();
  const rejected = new Set<string>();
  const quarantine = new Map();
  const verdict = mergeSymplaListingEventIntoCatalog(
    base({ external_id: '99', title: 'Culto da Igreja' }),
    byId,
    rejected,
    ingestOpts,
    quarantine
  );
  assert.equal(verdict.action, 'quarantine');
  assert.equal(rejected.has('99'), true);
  assert.equal(byId.has('99'), false);
  assert.equal(quarantine.has('99'), true);
});