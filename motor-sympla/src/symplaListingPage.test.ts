import assert from 'node:assert/strict';
import test from 'node:test';
import {
  appendUniqueSymplaListingEventUrls,
  parseSymplaListingTotalEventCountFromText,
  resolveSymplaListingMaxPages,
  shouldContinueSymplaListingVitrinePagination,
  shouldStopSymplaListingVitrineAfterPage,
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

test('parseSymplaListingTotalEventCountFromText lê total do DOM', () => {
  assert.equal(parseSymplaListingTotalEventCountFromText('23 eventos encontrados'), 23);
  assert.equal(parseSymplaListingTotalEventCountFromText('1 evento encontrado'), 1);
  assert.equal(parseSymplaListingTotalEventCountFromText('sem contagem'), null);
});

test('shouldStopSymplaListingVitrineAfterPage para sem novos únicos ou ao atingir total', () => {
  assert.deepEqual(
    shouldStopSymplaListingVitrineAfterPage({
      newUniqueVitrineIdsAdded: 0,
      vitrineUniqueIdCount: 23,
      totalEventsAdvertised: 30,
    }),
    { stop: true, reason: 'no_new_unique_urls' }
  );
  assert.deepEqual(
    shouldStopSymplaListingVitrineAfterPage({
      newUniqueVitrineIdsAdded: 3,
      vitrineUniqueIdCount: 23,
      totalEventsAdvertised: 23,
    }),
    { stop: true, reason: 'reached_total_from_page' }
  );
  assert.deepEqual(
    shouldStopSymplaListingVitrineAfterPage({
      newUniqueVitrineIdsAdded: 5,
      vitrineUniqueIdCount: 10,
      totalEventsAdvertised: 23,
    }),
    { stop: false }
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

test('shouldContinueSymplaListingVitrinePagination para sem novos únicos ou ao atingir total', () => {
  const base = {
    aborted: false,
    slotsRemaining: 30,
    workItemsAllocated: 5,
    listingPageNum: 2,
    maxListingPages: 6,
    vitrineUniqueIdCount: 23,
    totalEventsAdvertised: 50,
  };
  assert.equal(
    shouldContinueSymplaListingVitrinePagination({ ...base, lastBatchNewUniqueAdded: 0 }),
    false
  );
  assert.equal(
    shouldContinueSymplaListingVitrinePagination({
      ...base,
      vitrineUniqueIdCount: 23,
      totalEventsAdvertised: 23,
      lastBatchNewUniqueAdded: 2,
    }),
    false
  );
  assert.equal(
    shouldContinueSymplaListingVitrinePagination({ ...base, lastBatchNewUniqueAdded: 4 }),
    true
  );
});