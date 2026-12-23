import assert from 'node:assert/strict';
import test from 'node:test';
import {
  SYMPLA_MAX_REQUESTS_PER_CITY,
  SYMPLA_MAX_REQUESTS_PER_CRAWL,
  resolveSymplaMaxRequestsPerCity,
  resolveSymplaMaxRequestsPerCrawl,
} from './symplaCrawlLimits.js';

test('limites explícitos do Crawlee Sympla', () => {
  assert.equal(SYMPLA_MAX_REQUESTS_PER_CRAWL, 1000);
  assert.equal(SYMPLA_MAX_REQUESTS_PER_CITY, 60);
  assert.equal(resolveSymplaMaxRequestsPerCrawl(30), 1000);
  assert.equal(resolveSymplaMaxRequestsPerCity(30), 60);
  assert.equal(resolveSymplaMaxRequestsPerCity(6), 60);
});