import assert from 'node:assert/strict';
import test from 'node:test';
import {
  mergeSymplaLocalStreetWithCity,
  parseSymplaPortugueseProseDateRange,
  parseSymplaPresencialLocationLine,
} from './symplaEventPageTextExtract.js';

const DJAMILA_DATE =
  'De 18 de março de 2027, às 19h00; até 18 de março de 2027, às 21h30.';
const LUCIA_DATE =
  'De 18 de março de 2027, às 19h00; até 18 de março de 2027, às 21h30.';
const DJAMILA_VENUE = 'Evento presencial em Casa Salvatore, Salvador - BA';

test('parseSymplaPortugueseProseDateRange — intervalo março 2027', () => {
  for (const sample of [DJAMILA_DATE, LUCIA_DATE]) {
    const parsed = parseSymplaPortugueseProseDateRange(sample);
    assert.ok(parsed);
    assert.equal(parsed.start_date, '2027-03-18T22:00:00.000Z');
    assert.equal(parsed.end_date, '2027-03-19T00:30:00.000Z');
  }
});

test('parseSymplaPortugueseProseDateRange — data única', () => {
  const parsed = parseSymplaPortugueseProseDateRange('De 5 de janeiro de 2026, às 20h30.');
  assert.ok(parsed);
  assert.equal(parsed.end_date, null);
  assert.equal(parsed.start_date, '2026-01-05T23:30:00.000Z');
});

test('parseSymplaPresencialLocationLine — Casa Salvatore', () => {
  const loc = parseSymplaPresencialLocationLine(DJAMILA_VENUE);
  assert.deepEqual(loc, {
    venue_name: 'Casa Salvatore',
    city_name: 'Salvador',
    state_code: 'BA',
    address: 'Casa Salvatore, Salvador - BA',
  });
});

test('mergeSymplaLocalStreetWithCity acrescenta cidade/UF à rua', () => {
  const merged = mergeSymplaLocalStreetWithCity(
    'Rua dos Rodoviários, 888 Cabula',
    'Salvador',
    'BA'
  );
  assert.equal(merged, 'Rua dos Rodoviários, 888 Cabula, Salvador - BA');
});