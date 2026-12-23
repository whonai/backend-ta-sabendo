import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isSymplaBiletoEventUrl,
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