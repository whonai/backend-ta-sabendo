import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { normalizeEventIngestPayload } from './normalizeEventPayload.js';

test('normalizeEventIngestPayload preenche cidade, coords e publica pending_location', () => {
  const out = normalizeEventIngestPayload(
    {
      source: 'sympla',
      externalId: 'x1',
      title: 'Teste',
      category: 'shows',
      status: 'pending_location',
      citySlug: 'salvador-ba',
    },
    { preserveCuratorialStatus: true }
  );

  assert.equal(out.citySlug, 'salvador-ba');
  assert.equal(out.municipalityName, 'Salvador');
  assert.equal(out.municipalityUf, 'BA');
  assert.equal(out.status, 'published');
  assert.equal(out.geoPrecision, 'city_center');
  assert.ok(out.location);
  assert.ok(out.startDate instanceof Date);
  assert.ok(out.expiresAt instanceof Date);
});

test('normalizeEventIngestPayload espelha coordinates em location GeoJSON', () => {
  const out = normalizeEventIngestPayload({
    title: 'Com coords',
    category: 'shows',
    status: 'published',
    citySlug: 'feira-de-santana-ba',
    coordinates: { lat: -12.25, lng: -38.96 },
  });

  const loc = out.location as { type: string; coordinates: [number, number] };
  assert.equal(loc.type, 'Point');
  assert.deepEqual(loc.coordinates, [-38.96, -12.25]);
});