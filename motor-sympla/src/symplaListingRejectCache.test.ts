import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  loadSymplaListingRejectCache,
  loadSymplaListingRejectCacheState,
  mergeSymplaListingRejectCacheEntries,
  persistSymplaListingRejectCache,
  SYMPLA_LISTING_REJECT_CACHE_MS,
} from './symplaListingRejectCache.js';
import { selectSymplaListingWorkItems } from './symplaListingWorkSelection.js';

test('SYMPLA_LISTING_REJECT_CACHE_MS é 24 horas', () => {
  assert.equal(SYMPLA_LISTING_REJECT_CACHE_MS, 86_400_000);
});

test('mergeSymplaListingRejectCacheEntries mantém a rejeição mais recente', () => {
  const merged = mergeSymplaListingRejectCacheEntries(
    { a: { reason: 'wrong_city', rejectedAt: '2026-01-01T00:00:00.000Z' } },
    { a: { reason: 'out_of_date_window', rejectedAt: '2026-01-02T00:00:00.000Z' } }
  );
  assert.equal(merged.a?.reason, 'out_of_date_window');
});

test('persist e load do cache de rejeição por cidade', async () => {
  const outputDir = await fs.mkdtemp(path.join(os.tmpdir(), 'sympla-reject-cache-'));
  const now = Date.parse('2026-12-23T12:00:00.000Z');
  await persistSymplaListingRejectCache(
    'salvador-ba',
    outputDir,
    new Set(['3623497', '3615946']),
    new Map([
      ['3623497', 'out_of_date_window'],
      ['3615946', 'out_of_date_window'],
    ]),
    '2026-12-23T12:00:00.000Z',
    { nowMs: now }
  );
  const loaded = await loadSymplaListingRejectCache('salvador-ba', outputDir, { nowMs: now });
  assert.deepEqual([...loaded].sort(), ['3615946', '3623497']);
});

test('cache event_page_extraction_failed bloqueia fila de raspagem', async () => {
  const outputDir = await fs.mkdtemp(path.join(os.tmpdir(), 'sympla-reject-cache-'));
  const now = Date.parse('2026-12-23T12:00:00.000Z');
  await persistSymplaListingRejectCache(
    'salvador-ba',
    outputDir,
    new Set(['3615946', '3623497']),
    new Map([
      ['3615946', 'event_page_extraction_failed'],
      ['3623497', 'event_page_extraction_failed'],
    ]),
    '2026-12-23T12:00:00.000Z',
    { nowMs: now }
  );
  const state = await loadSymplaListingRejectCacheState('salvador-ba', outputDir, { nowMs: now });
  const urls = [
    'https://www.sympla.com.br/evento/falha-a/3615946',
    'https://www.sympla.com.br/evento/ok/3686980',
  ];
  const work = selectSymplaListingWorkItems({
    listingUrlsInOrder: urls,
    maxEventPages: 10,
    freshMongoIds: new Set(),
    listingRejectedIds: state.blockedIds,
    collectedIds: new Set(),
    apiEventsById: new Map(),
    citySlug: 'salvador-ba',
    isApiDetailComplete: () => false,
    externalIdFromUrl: (url) => {
      const m = url.match(/(\d+)$/);
      return m?.[1] ?? null;
    },
  });
  assert.equal(work.urlsToEnqueue.length, 1);
  assert.match(work.urlsToEnqueue[0]!, /3686980/);
});

test('entradas expiradas não retornam no load', async () => {
  const outputDir = await fs.mkdtemp(path.join(os.tmpdir(), 'sympla-reject-cache-'));
  const rejectedAt = '2026-12-20T12:00:00.000Z';
  const now = Date.parse('2026-12-23T13:00:00.000Z');
  await persistSymplaListingRejectCache(
    'salvador-ba',
    outputDir,
    new Set(['99']),
    new Map([['99', 'wrong_city']]),
    rejectedAt,
    { nowMs: now - SYMPLA_LISTING_REJECT_CACHE_MS - 1000 }
  );
  const loaded = await loadSymplaListingRejectCache('salvador-ba', outputDir, { nowMs: now });
  assert.equal(loaded.size, 0);
});