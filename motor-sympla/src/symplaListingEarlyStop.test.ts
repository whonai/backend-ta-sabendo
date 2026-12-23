import assert from 'node:assert/strict';
import test from 'node:test';
import {
  SymplaListingEarlyStop,
  SYMPLA_LISTING_EARLY_STOP_CONSECUTIVE,
} from './symplaListingEarlyStop.js';

const window = { fromYmd: '2025-12-05', toYmd: '2025-12-19' };

test('early stop após N eventos consecutivos além da janela (com contagem ativa)', () => {
  const stop = new SymplaListingEarlyStop();
  stop.enableAfterFirstListingPass();
  stop.observeStartDate('2025-12-10T20:00:00-03:00', window);
  assert.equal(stop.tripped, false);
  for (let i = 0; i < SYMPLA_LISTING_EARLY_STOP_CONSECUTIVE - 1; i += 1) {
    stop.observeStartDate('2025-12-30T20:00:00-03:00', window);
    assert.equal(stop.tripped, false);
  }
  stop.observeStartDate('2025-12-31T20:00:00-03:00', window);
  assert.equal(stop.tripped, true);
});

test('disableObservation impede novo disparo após a vitrine', () => {
  const stop = new SymplaListingEarlyStop();
  stop.enableAfterFirstListingPass();
  stop.disableObservation();
  for (let i = 0; i < SYMPLA_LISTING_EARLY_STOP_CONSECUTIVE + 5; i += 1) {
    stop.observeStartDate('2030-01-01T12:00:00-03:00', window);
  }
  assert.equal(stop.tripped, false);
});

test('destaques no topo não disparam early stop antes do 2º pass', () => {
  const stop = new SymplaListingEarlyStop();
  for (let i = 0; i < SYMPLA_LISTING_EARLY_STOP_CONSECUTIVE + 2; i += 1) {
    stop.observeStartDate('2026-06-01T20:00:00-03:00', window);
  }
  assert.equal(stop.tripped, false);
});

test('evento dentro da janela zera contagem', () => {
  const stop = new SymplaListingEarlyStop();
  stop.enableAfterFirstListingPass();
  stop.observeStartDate('2025-12-30T20:00:00-03:00', window);
  stop.observeStartDate('2025-12-31T20:00:00-03:00', window);
  stop.observeStartDate('2025-12-08T20:00:00-03:00', window);
  stop.observeStartDate('2026-01-30T20:00:00-03:00', window);
  assert.equal(stop.tripped, false);
});