import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeSymplaEventUrl, symplaExternalIdFromUrl } from './symplaUrl.js';

test('symplaExternalIdFromUrl extracts id', () => {
  assert.equal(symplaExternalIdFromUrl('https://www.sympla.com.br/evento/show-rock/1234567'), '1234567');
});

test('normalizeSymplaEventUrl strips query', () => {
  assert.equal(
    normalizeSymplaEventUrl('https://www.sympla.com.br/evento/festa/999?utm=abc'),
    'https://www.sympla.com.br/evento/festa/999'
  );
});