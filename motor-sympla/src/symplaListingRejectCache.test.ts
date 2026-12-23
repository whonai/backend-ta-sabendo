import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  loadSymplaListingRejectCache,
  persistSymplaListingRejectCache,
  SYMPLA_LISTING_REJECT_CACHE_MS,
} from './symplaListingRejectCache.js';

test('SYMPLA_LISTING_REJECT_CACHE_MS é 24 horas', () => {
  assert.equal(SYMPLA_LISTING_REJECT_CACHE_MS, 86_400_000);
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