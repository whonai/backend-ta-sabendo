import assert from 'node:assert/strict';
import test from 'node:test';
import { shouldTrackSymplaRateLimitResponse } from './symplaHttpRateLimitSignals.js';

test('ignora assets estáticos do Sympla', () => {
  assert.equal(
    shouldTrackSymplaRateLimitResponse(
      'https://www.sympla.com.br/static/app.js',
      'application/javascript'
    ),
    false
  );
});

test('conta listagem e discovery BFF', () => {
  assert.equal(
    shouldTrackSymplaRateLimitResponse(
      'https://www.sympla.com.br/eventos/salvador-ba',
      'text/html'
    ),
    true
  );
  assert.equal(
    shouldTrackSymplaRateLimitResponse(
      'https://discovery-bff.sympla.com.br/search',
      'application/json'
    ),
    true
  );
});