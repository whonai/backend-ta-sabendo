import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import {
  assertEventGeoQueryable,
  syncEventLocationGeoJson,
} from './eventGeoIntegrity.js';

test('syncEventLocationGeoJson cria location a partir de coordinates', () => {
  const doc: Record<string, unknown> = {
    id: 'evt-1',
    coordinates: { lat: -12.25, lng: -38.96 },
  };
  assert.equal(syncEventLocationGeoJson(doc), true);
  const loc = doc.location as { type: string; coordinates: [number, number] };
  assert.equal(loc.type, 'Point');
  assert.deepEqual(loc.coordinates, [-38.96, -12.25]);
  assert.doesNotThrow(() => assertEventGeoQueryable(doc));
});

test('assertEventGeoQueryable falha se coordinates existir sem location', () => {
  assert.throws(
    () =>
      assertEventGeoQueryable({
        id: 'broken',
        coordinates: { lat: 1, lng: 2 },
      }),
    /location GeoJSON ausente/
  );
});