import assert from 'node:assert/strict';
import test from 'node:test';
import { extractEventUrlsFromSymplaApiJson, looksLikeSymplaListingApi } from './symplaListingApiCapture.js';

test('looksLikeSymplaListingApi matches Next.js data JSON', () => {
  assert.equal(
    looksLikeSymplaListingApi(
      'https://www.sympla.com.br/_next/data/abc123/eventos/salvador-ba.json',
      'application/json; charset=utf-8'
    ),
    true
  );
});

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

test('looksLikeSymplaListingApi rejects ticket batch / purchase JSON', () => {
  const json = 'application/json; charset=utf-8';
  assert.equal(
    looksLikeSymplaListingApi(
      'https://www.sympla.com.br/api/event/v4/3686980/tickets/grouped',
      json
    ),
    false
  );
  assert.equal(
    looksLikeSymplaListingApi('https://www.sympla.com.br/purchase/checkout/session', json),
    false
  );
});

test('extractEventUrlsFromSymplaApiJson finds slug+id', () => {
  const urls = extractEventUrlsFromSymplaApiJson({
    data: [{ slug: 'festa-exemplo', id: 12345, title: 'Festa' }],
  });
  assert.equal(urls[0], 'https://www.sympla.com.br/evento/festa-exemplo/12345');
});

test('extractEventUrlsFromSymplaApiJson encontra URL personalizada na raiz', () => {
  const urls = extractEventUrlsFromSymplaApiJson({
    data: [
      {
        url: 'https://www.sympla.com.br/game-con-bahia-2027__3651481',
        title: 'Game Con',
      },
    ],
  });
  assert.equal(urls[0], 'https://www.sympla.com.br/game-con-bahia-2027__3651481');
});