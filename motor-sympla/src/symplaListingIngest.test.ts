import assert from 'node:assert/strict';
import test from 'node:test';
import type { NormalizedSymplaEvent } from './types.js';
import {
  classifySymplaListingEvent,
  mergeSymplaListingEventIntoCatalog,
  symplaListingRejectBlocksEventUrl,
} from './symplaListingIngest.js';

const ingestOpts = {
  dateWindow: { fromYmd: '2025-12-05', toYmd: '2025-12-12' },
  targetCitySlug: 'feira-de-santana-ba',
};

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
  app_category: 'shows',
  ticket_url: 'https://www.sympla.com.br/evento/x/1',
  scraped_at: '2025-12-05T00:00:00.000Z',
  city_slug: 'feira-de-santana-ba',
  ...overrides,
});

test('classifySymplaListingEvent publica workshop como palestras', () => {
  const v = classifySymplaListingEvent(base({ title: 'Workshop de vendas' }), ingestOpts);
  assert.equal(v.action, 'keep');
  if (v.action === 'keep') assert.equal(v.event.app_category, 'palestras');
});

test('classifySymplaListingEvent descarta data fora da semana', () => {
  const v = classifySymplaListingEvent(
    base({ start_date: '2026-03-01T20:00:00-03:00' }),
    ingestOpts
  );
  assert.equal(v.action, 'reject');
  if (v.action === 'reject') assert.equal(v.reason, 'out_of_date_window');
});

test('classifySymplaListingEvent mantém evento em andamento (início antes da janela)', () => {
  const v = classifySymplaListingEvent(
    base({
      start_date: '2025-12-04T10:00:00-03:00',
      end_date: '2025-12-08T22:00:00-03:00',
    }),
    ingestOpts
  );
  assert.equal(v.action, 'keep');
});

test('classifySymplaListingEvent mantém Bileto na vitrine quando título confirma a cidade', () => {
  const v = classifySymplaListingEvent(
    base({
      external_id: 'bileto-999',
      title: 'Festival de Verão de Salvador 2027',
      ticket_url: 'https://bileto.sympla.com.br/event/999',
      listing_city_name: 'São Paulo',
      listing_state_code: 'SP',
      venue_name: 'Arena Festival',
      address: 'Arena Festival',
    }),
    { ...ingestOpts, targetCitySlug: 'salvador-ba' }
  );
  assert.equal(v.action, 'keep');
});

test('classifySymplaListingEvent descarta cidade divergente no JSON', () => {
  const v = classifySymplaListingEvent(
    base({
      listing_city_name: 'Salvador',
      listing_state_code: 'BA',
      address: 'Largo Campo Grande, Salvador - BA',
    }),
    ingestOpts
  );
  assert.equal(v.action, 'reject');
  if (v.action === 'reject') assert.equal(v.reason, 'wrong_city');
});

test('classifySymplaListingEvent diferem card sem data para defer (fila de página)', () => {
  const v = classifySymplaListingEvent(base({ start_date: '' }), ingestOpts);
  assert.equal(v.action, 'defer');
  if (v.action === 'defer') assert.equal(v.reason, 'missing_start_date');
  assert.equal(symplaListingRejectBlocksEventUrl('missing_start_date'), false);
  assert.equal(symplaListingRejectBlocksEventUrl('event_page_extraction_failed'), true);
});

test('mergeSymplaListingEventIntoCatalog não bloqueia URL quando falta start_date na listagem', () => {
  const byId = new Map<string, NormalizedSymplaEvent>();
  const rejected = new Set<string>();
  const verdict = mergeSymplaListingEventIntoCatalog(
    base({ external_id: '42', start_date: '' }),
    byId,
    rejected,
    ingestOpts
  );
  assert.equal(verdict.action, 'defer');
  assert.equal(rejected.has('42'), false);
  assert.equal(byId.has('42'), false);
});

test('mergeSymplaListingEventIntoCatalog publica culto como espiritualidade', () => {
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
  assert.equal(verdict.action, 'keep');
  assert.equal(rejected.has('99'), false);
  assert.equal(byId.has('99'), true);
  const stored = byId.get('99');
  assert.equal(stored?.app_category, 'espiritualidade');
});