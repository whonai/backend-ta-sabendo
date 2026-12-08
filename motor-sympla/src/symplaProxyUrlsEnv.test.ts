import assert from 'node:assert/strict';
import test from 'node:test';
import { parseProxyUrlsFromEnv } from './symplaProxyUrlsEnv.js';

test('parseProxyUrlsFromEnv aceita vírgula ou espaço', () => {
  assert.deepEqual(parseProxyUrlsFromEnv({ PROXY_URLS: 'http://a, http://b' }), [
    'http://a',
    'http://b',
  ]);
});

test('parseProxyUrlsFromEnv vazio sem env', () => {
  assert.deepEqual(parseProxyUrlsFromEnv({}), []);
});