import assert from 'node:assert/strict';
import test from 'node:test';
import {
  TIER_1_DAILY,
  TIER_1_PINNED_CITY_SLUGS,
  TIER_2_WEEKLY,
  partitionCitySlugsRoundRobin,
  resolveCitySlugsForTier,
  resolveTier1BatchIndexFromSchedule,
  resolveTier1CronSlotIndex,
  resolveTier2BatchIndexFromSchedule,
  weekdayIndexMon0InTimeZone,
} from './cities.js';

test('partitionCitySlugsRoundRobin divide ~60 cidades em 3 fatias equilibradas', () => {
  const total = 3;
  const slices = [0, 1, 2].map((batch) =>
    partitionCitySlugsRoundRobin(TIER_2_WEEKLY, batch, total)
  );
  assert.equal(slices[0]!.length + slices[1]!.length + slices[2]!.length, TIER_2_WEEKLY.length);
  for (const slice of slices) {
    assert.ok(slice.length >= 19 && slice.length <= 21);
  }
  assert.deepEqual(
    [...new Set(slices.flat())].sort(),
    [...TIER_2_WEEKLY].sort()
  );
});

test('resolveTier2BatchIndexFromSchedule repete fatia seg/qui, ter/sex, qua/sáb', () => {
  const env = { SYMPLA_SCHEDULE_TZ: 'UTC' };
  const mon = new Date('2026-12-07T12:00:00.000Z'); // Mon UTC
  const thu = new Date('2026-12-10T12:00:00.000Z');
  const tue = new Date('2026-12-08T12:00:00.000Z');
  const fri = new Date('2026-12-11T12:00:00.000Z');
  assert.equal(resolveTier2BatchIndexFromSchedule(mon, env), 0);
  assert.equal(resolveTier2BatchIndexFromSchedule(thu, env), 0);
  assert.equal(resolveTier2BatchIndexFromSchedule(tue, env), 1);
  assert.equal(resolveTier2BatchIndexFromSchedule(fri, env), 1);
});

test('domingo sem tier 2 automático', () => {
  const sun = new Date('2026-12-06T15:00:00.000Z');
  assert.equal(weekdayIndexMon0InTimeZone(sun, 'UTC'), 6);
  assert.equal(resolveTier2BatchIndexFromSchedule(sun, { SYMPLA_SCHEDULE_TZ: 'UTC' }), null);
});

test('BATCH explícito 0|1|2 com TOTAL_BATCHES=3', () => {
  const env = { TIER: '2', TOTAL_BATCHES: '3', BATCH: '1' };
  const slugs = resolveCitySlugsForTier(env);
  const expected = partitionCitySlugsRoundRobin(TIER_2_WEEKLY, 1, 3);
  assert.deepEqual(slugs, expected);
});

test('tier 1 cron seg/qua/sex alterna lotes 0–2 (semana par) e 3–5 (semana ímpar)', () => {
  const env = { SYMPLA_SCHEDULE_TZ: 'UTC', TOTAL_BATCHES: '6' };
  const monEven = new Date('2026-12-07T12:00:00.000Z'); // ISO semana 50 (par)
  const wedEven = new Date('2026-12-09T12:00:00.000Z');
  const friEven = new Date('2026-12-11T12:00:00.000Z');
  assert.equal(resolveTier1BatchIndexFromSchedule(monEven, env), 0);
  assert.equal(resolveTier1BatchIndexFromSchedule(wedEven, env), 1);
  assert.equal(resolveTier1BatchIndexFromSchedule(friEven, env), 2);

  const monOdd = new Date('2026-12-14T12:00:00.000Z'); // ISO semana 51 (ímpar)
  const wedOdd = new Date('2026-12-16T12:00:00.000Z');
  const friOdd = new Date('2026-12-18T12:00:00.000Z');
  assert.equal(resolveTier1BatchIndexFromSchedule(monOdd, env), 3);
  assert.equal(resolveTier1BatchIndexFromSchedule(wedOdd, env), 4);
  assert.equal(resolveTier1BatchIndexFromSchedule(friOdd, env), 5);
});

test('resolveTier1CronSlotIndex mapeia seg/qu/sex para 0/1/2', () => {
  assert.equal(resolveTier1CronSlotIndex(0), 0);
  assert.equal(resolveTier1CronSlotIndex(2), 1);
  assert.equal(resolveTier1CronSlotIndex(4), 2);
});

test('tier 1 automático fixa Salvador e Feira e fatia o restante (~13 cidades com 6 fatias)', () => {
  const mon = new Date('2026-12-07T12:00:00.000Z');
  const batchIndex = resolveTier1BatchIndexFromSchedule(mon, { SYMPLA_SCHEDULE_TZ: 'UTC' });
  const slugs = resolveCitySlugsForTier({
    TIER: '1',
    TOTAL_BATCHES: '6',
    BATCH: String(batchIndex),
  });
  const rotation = TIER_1_DAILY.filter((s) => !TIER_1_PINNED_CITY_SLUGS.includes(s));
  const expected = [
    ...TIER_1_PINNED_CITY_SLUGS,
    ...partitionCitySlugsRoundRobin(rotation, batchIndex, 6),
  ];
  assert.deepEqual(slugs, expected);
  assert.deepEqual(slugs.slice(0, 2), TIER_1_PINNED_CITY_SLUGS);
  assert.ok(slugs.length >= 12 && slugs.length <= 15);
});

test('tier 1 SYMPLA_TIER1_BATCH_MODE=full mantém todas as cidades', () => {
  const slugs = resolveCitySlugsForTier({ TIER: '1', SYMPLA_TIER1_BATCH_MODE: 'full' });
  assert.deepEqual(slugs, TIER_1_DAILY);
});