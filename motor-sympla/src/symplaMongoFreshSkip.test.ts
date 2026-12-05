import assert from 'node:assert/strict';
import test from 'node:test';
import { symplaEventUpdatedAtMs, SYMPPLA_MONGO_FRESH_WINDOW_MS } from './symplaMongoFreshSkip.js';

test('symplaEventUpdatedAtMs parseia ISO string', () => {
  assert.equal(
    symplaEventUpdatedAtMs('2026-12-05T12:00:00.000Z'),
    Date.parse('2026-12-05T12:00:00.000Z')
  );
});

test('symplaEventUpdatedAtMs rejeita valor inválido', () => {
  assert.equal(symplaEventUpdatedAtMs(''), null);
  assert.equal(symplaEventUpdatedAtMs(undefined), null);
});

test('SYMPPLA_MONGO_FRESH_WINDOW_MS é 24 horas', () => {
  assert.equal(SYMPPLA_MONGO_FRESH_WINDOW_MS, 86_400_000);
});