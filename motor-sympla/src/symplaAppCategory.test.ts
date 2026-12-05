import assert from 'node:assert/strict';
import test from 'node:test';
import { mapSymplaCategoryToApp } from './symplaAppCategory.js';

test('mapSymplaCategoryToApp festas e shows', () => {
  assert.equal(mapSymplaCategoryToApp('Festas e Shows'), 'shows_festas');
});

test('mapSymplaCategoryToApp fallback', () => {
  assert.equal(mapSymplaCategoryToApp('Algo desconhecido'), 'outros');
});