import assert from 'node:assert/strict';
import test from 'node:test';
import { SymplaCircuitBreaker } from './symplaCircuitBreaker.js';

test('circuit breaker dispara após 2x 403', () => {
  const breaker = new SymplaCircuitBreaker();
  breaker.recordHttpStatus(403);
  assert.equal(breaker.tripped, false);
  breaker.recordHttpStatus(403);
  assert.equal(breaker.tripped, true);
});

test('sucesso zera contagem', () => {
  const breaker = new SymplaCircuitBreaker();
  breaker.recordHttpStatus(403);
  breaker.recordHttpStatus(200);
  breaker.recordHttpStatus(403);
  assert.equal(breaker.tripped, false);
});