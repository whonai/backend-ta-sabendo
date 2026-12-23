import assert from 'node:assert/strict';
import test from 'node:test';
import { symplaIgnoreCache } from './symplaIgnoreCache.js';

test('symplaIgnoreCache aceita SYMPLA_IGNORE_CACHE=true', () => {
  assert.equal(symplaIgnoreCache({ SYMPLA_IGNORE_CACHE: 'true' }), true);
  assert.equal(symplaIgnoreCache({ SYMPLA_IGNORE_CACHE: '1' }), true);
  assert.equal(symplaIgnoreCache({}), false);
  assert.equal(symplaIgnoreCache({ SYMPPLA_IGNORE_CACHE: 'true' }), true);
});