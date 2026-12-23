import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isSymplaBiletoEventUrl,
  isSymplaEventRequestUrl,
  normalizeSymplaEventUrl,
  symplaExternalIdFromUrl,
  symplaListingPageUrl,
  symplaListingUrl,
} from './symplaUrl.js';

test('symplaExternalIdFromUrl extracts id', () => {
  assert.equal(symplaExternalIdFromUrl('https://www.sympla.com.br/evento/show-rock/1234567'), '1234567');
});

test('symplaListingUrl ordena por data', () => {
  const url = symplaListingUrl('salvador-ba');
  assert.match(url, /sort=date/);
  assert.equal(url.startsWith('https://www.sympla.com.br/eventos/salvador-ba'), true);
});

test('symplaListingPageUrl pagina vitrine', () => {
  assert.equal(symplaListingPageUrl('salvador-ba', 1), symplaListingUrl('salvador-ba'));
  assert.match(symplaListingPageUrl('salvador-ba', 3), /page=3/);
});

test('normalizeSymplaEventUrl strips query', () => {
  assert.equal(
    normalizeSymplaEventUrl('https://www.sympla.com.br/evento/festa/999?utm=abc'),
    'https://www.sympla.com.br/evento/festa/999'
  );
});

test('bileto URLs use bileto host and prefixed external id', () => {
  const raw = 'https://bileto.sympla.com.br/event/126867/d/413678/s/2692849';
  assert.equal(
    normalizeSymplaEventUrl(raw),
    'https://bileto.sympla.com.br/event/126867'
  );
  assert.equal(symplaExternalIdFromUrl(raw), 'bileto-126867');
  assert.equal(symplaExternalIdFromUrl('https://www.sympla.com.br/evento/x/126867'), '126867');
  assert.equal(isSymplaBiletoEventUrl(raw), true);
  assert.equal(isSymplaBiletoEventUrl('https://www.sympla.com.br/evento/x/1'), false);
});

test('symplaExternalIdFromUrl aceita slug__id em /evento/ e na raiz', () => {
  assert.equal(
    symplaExternalIdFromUrl('https://www.sympla.com.br/evento/show-rock__1234567'),
    '1234567'
  );
  assert.equal(
    symplaExternalIdFromUrl('https://www.sympla.com.br/game-con-bahia-2027__3651481'),
    '3651481'
  );
});

test('normalizeSymplaEventUrl aceita URL personalizada na raiz', () => {
  const url = 'https://www.sympla.com.br/game-con-bahia-2027__3651481?utm=1';
  assert.equal(
    normalizeSymplaEventUrl(url),
    'https://www.sympla.com.br/game-con-bahia-2027__3651481'
  );
});

test('descoberta rejeita play, produtor e vitrine /eventos', () => {
  assert.equal(
    normalizeSymplaEventUrl('https://www.sympla.com.br/play/show-online__99'),
    null
  );
  assert.equal(normalizeSymplaEventUrl('https://www.sympla.com.br/eventos/salvador-ba'), null);
  assert.equal(
    normalizeSymplaEventUrl('https://www.sympla.com.br/produtor/foo__123'),
    null
  );
  assert.equal(isSymplaEventRequestUrl('https://www.sympla.com.br/play/stream/1'), false);
  assert.equal(isSymplaEventRequestUrl('https://www.sympla.com.br/game-con__1'), true);
});