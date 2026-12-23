import assert from 'node:assert/strict';
import test from 'node:test';
import {
  appendUniqueSymplaListingEventUrls,
  resolveSymplaListingMaxPages,
  shouldContinueSymplaListingVitrinePagination,
  SYMPLA_LISTING_VITRINE_PAGE_SAFE_CAP,
} from './symplaListingPage.js';

test('resolveSymplaListingMaxPages respeita teto seguro padrão', () => {
  assert.equal(SYMPLA_LISTING_VITRINE_PAGE_SAFE_CAP, 6);
  assert.equal(resolveSymplaListingMaxPages({ maxEventPages: 30 }), 6);
  assert.equal(resolveSymplaListingMaxPages({ maxEventPages: 6, hardCap: 20 }), 2);
});

test('appendUniqueSymplaListingEventUrls deduplica mantendo ordem', () => {
  const ordered: string[] = [];
  const seen = new Set<string>();
  const u1 = 'https://www.sympla.com.br/evento/show-a/1';
  const u2 = 'https://www.sympla.com.br/evento/show-b/2';
  assert.equal(appendUniqueSymplaListingEventUrls(ordered, seen, [u1, u2, u1]), 2);
  assert.deepEqual(ordered, [u1, u2]);
});

test('shouldContinueSymplaListingVitrinePagination avança com vagas de trabalho inéditas', () => {
  const base = {
    aborted: false,
    slotsRemaining: 30,
    listingPageNum: 1,
    maxListingPages: 6,
  };
  assert.equal(
    shouldContinueSymplaListingVitrinePagination({ ...base, workItemsAllocated: 5 }),
    true
  );
  assert.equal(
    shouldContinueSymplaListingVitrinePagination({ ...base, workItemsAllocated: 30 }),
    false
  );
  assert.equal(
    shouldContinueSymplaListingVitrinePagination({
      ...base,
      workItemsAllocated: 5,
      listingPageNum: 6,
    }),
    false
  );
});

test('shouldContinueSymplaListingVitrinePagination ignora early stop da listagem', () => {
  assert.equal(
    shouldContinueSymplaListingVitrinePagination({
      aborted: false,
      slotsRemaining: 30,
      workItemsAllocated: 2,
      listingPageNum: 1,
      maxListingPages: 6,
    }),
    true
  );
});