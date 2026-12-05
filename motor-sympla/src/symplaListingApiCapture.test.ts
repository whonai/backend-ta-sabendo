import assert from 'node:assert/strict';
import test from 'node:test';
import { extractEventUrlsFromSymplaApiJson, looksLikeSymplaListingApi } from './symplaListingApiCapture.js';

test('looksLikeSymplaListingApi matches search JSON', () => {
  assert.equal(
    looksLikeSymplaListingApi(
      'https://www.sympla.com.br/discovery-bff/search/v4?city=fsa',
      'application/json; charset=utf-8'
    ),
    true
  );
  assert.equal(
    looksLikeSymplaListingApi(
      'https://api.sympla.com.br/v2/search/events?city=fsa',
      'application/json; charset=utf-8'
    ),
    true
  );
  assert.equal(looksLikeSymplaListingApi('https://www.sympla.com.br/eventos/x', 'text/html'), false);
});

test('extractEventUrlsFromSymplaApiJson finds slug+id', () => {
  const urls = extractEventUrlsFromSymplaApiJson({
    data: [{ slug: 'festa-exemplo', id: 12345, title: 'Festa' }],
  });
  assert.equal(urls[0], 'https://www.sympla.com.br/evento/festa-exemplo/12345');
});