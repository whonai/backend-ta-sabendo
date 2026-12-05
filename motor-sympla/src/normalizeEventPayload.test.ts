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