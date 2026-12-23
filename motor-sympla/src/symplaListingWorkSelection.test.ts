import assert from 'node:assert/strict';
import test from 'node:test';
import type { NormalizedSymplaEvent } from './types.js';
import { selectSymplaListingWorkItems } from './symplaListingWorkSelection.js';

const stubEvent = (id: string): NormalizedSymplaEvent => ({
  external_id: id,
  source: 'sympla',
  title: `Event ${id}`,
  start_date: '2025-12-25T20:00:00-03:00',
  end_date: null,
  venue_name: 'Local',
  address: 'Rua 1, Salvador, BA',
  latitude: null,
  longitude: null,
  coordinates: null,
  image_url: null,
  is_free: false,
  is_online: false,
  sympla_category: 'Festas e Shows',
  app_category: 'shows',
  ticket_url: `https://www.sympla.com.br/evento/x/${id}`,
  scraped_at: '2025-12-23T00:00:00.000Z',
  city_slug: 'salvador-ba',
});

test('selectSymplaListingWorkItems pula frescos e avança na vitrine', () => {
  const urls = Array.from({ length: 50 }, (_, i) => `https://www.sympla.com.br/evento/e/${i + 1}`);
  const fresh = new Set(['1', '2', '3', '4', '5', '6', '7', '8', '9', '10']);
  const work = selectSymplaListingWorkItems({
    listingUrlsInOrder: urls,
    maxEventPages: 30,
    freshMongoIds: fresh,
    listingRejectedIds: new Set(),
    collectedIds: new Set(),
    apiEventsById: new Map(),
    citySlug: 'salvador-ba',
    isApiDetailComplete: () => false,
    externalIdFromUrl: (url) => url.split('/').pop() ?? null,
  });

  assert.equal(work.skippedFreshMongo, 10);
  assert.equal(work.urlsToEnqueue.length, 30);
  assert.equal(work.urlsToEnqueue[0], urls[10]);
  assert.equal(work.apiEventsToAccept.length, 0);
});

test('selectSymplaListingWorkItems intercala API completa sem fixar nos primeiros 20 do mapa', () => {
  const urls = ['https://www.sympla.com.br/evento/a/1', 'https://www.sympla.com.br/evento/b/2'];
  const api = new Map<string, NormalizedSymplaEvent>([['1', stubEvent('1')]]);
  const work = selectSymplaListingWorkItems({
    listingUrlsInOrder: urls,
    maxEventPages: 2,
    freshMongoIds: new Set(),
    listingRejectedIds: new Set(),
    collectedIds: new Set(),
    apiEventsById: api,
    citySlug: 'salvador-ba',
    isApiDetailComplete: (ev) => ev.external_id === '1',
    externalIdFromUrl: (url) => url.split('/').pop() ?? null,
  });

  assert.equal(work.apiEventsToAccept.length, 1);
  assert.equal(work.apiEventsToAccept[0]!.external_id, '1');
  assert.equal(work.urlsToEnqueue.length, 1);
  assert.equal(work.urlsToEnqueue[0], urls[1]);
});