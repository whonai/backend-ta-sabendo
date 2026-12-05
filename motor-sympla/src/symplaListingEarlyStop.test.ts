import assert from 'node:assert/strict';
import test from 'node:test';
import { SymplaListingEarlyStop } from './symplaListingEarlyStop.js';

const window = { fromYmd: '2025-12-05', toYmd: '2025-12-12' };

test('early stop após 3 eventos consecutivos além da janela', () => {
  const stop = new SymplaListingEarlyStop();
  stop.observeStartDate('2025-12-10T20:00:00-03:00', window);
  assert.equal(stop.tripped, false);
  stop.observeStartDate('2025-12-20T20:00:00-03:00', window);
  stop.observeStartDate('2025-12-21T20:00:00-03:00', window);
  assert.equal(stop.tripped, false);
  stop.observeStartDate('2025-12-22T20:00:00-03:00', window);
  assert.equal(stop.tripped, true);
});

test('evento dentro da janela zera contagem', () => {
  const stop = new SymplaListingEarlyStop();
  stop.observeStartDate('2025-12-20T20:00:00-03:00', window);
  stop.observeStartDate('2025-12-21T20:00:00-03:00', window);
  stop.observeStartDate('2025-12-08T20:00:00-03:00', window);
  stop.observeStartDate('2025-12-30T20:00:00-03:00', window);
  assert.equal(stop.tripped, false);
});