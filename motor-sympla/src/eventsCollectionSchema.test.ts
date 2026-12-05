import assert from 'node:assert/strict';
import test from 'node:test';
import {
  bahiaYmdHmToStartDate,
  computeSymplaEventExpiresAt,
  extractCitySlugFromAddressOrText,
  symplaEventToEventsCollectionDoc,
} from './eventsCollectionSchema.js';
import type { NormalizedSymplaEvent } from './types.js';

function baseSympla(over: Partial<NormalizedSymplaEvent> = {}): NormalizedSymplaEvent {
  return {
    external_id: '404353',
    source: 'sympla',
    title: 'Show Teste',
    start_date: '2026-12-19T21:00:00-03:00',
    end_date: null,
    venue_name: 'Alto do Andu',
    address: 'Alto do Andu, Salvador - BA',
    latitude: -12.9388,
    longitude: -38.4139,
    coordinates: [-38.4139, -12.9388],
    image_url: 'https://img.example/x.jpg',
    is_free: false,
    is_online: false,
    sympla_category: 'Show',
    app_category: 'shows' as NormalizedSymplaEvent['app_category'],
    ticket_url: 'https://www.sympla.com.br/evento/x/404353',
    scraped_at: '2026-12-01T12:00:00.000Z',
    city_slug: 'salvador-ba',
    ...over,
  };
}

test('symplaEventToEventsCollectionDoc produz documento enxuto', () => {
  const doc = symplaEventToEventsCollectionDoc(baseSympla());
  assert.equal(doc.externalId, '404353');
  assert.equal(doc.source, 'sympla');
  assert.equal(doc.citySlug, 'salvador-ba');
  assert.ok(doc.startDate instanceof Date);
  assert.ok(doc.expiresAt.getTime() > doc.startDate.getTime());
  assert.deepEqual(doc.location?.coordinates, [-38.4139, -12.9388]);
  assert.equal('dayLabel' in doc, false);
  assert.equal('external_id' in doc, false);
  assert.equal(doc.status, 'published');
  assert.equal(doc.geoPrecision, undefined);
});

test('symplaEventToEventsCollectionDoc grava geoPrecision exact', () => {
  const doc = symplaEventToEventsCollectionDoc(
    baseSympla({ geo_precision: 'exact' })
  );
  assert.equal(doc.geoPrecision, 'exact');
});

test('bahiaYmdHmToStartDate monta ISO em America/Bahia', () => {
  const d = bahiaYmdHmToStartDate('2026-12-19', '21:00');
  assert.equal(d.toISOString(), '2026-12-20T00:00:00.000Z');
});

test('extractCitySlugFromAddressOrText parseia Salvador - BA', () => {
  assert.equal(extractCitySlugFromAddressOrText('Alto do Andu, Salvador - BA'), 'salvador-ba');
});

test('computeSymplaEventExpiresAt usa end_date quando presente', () => {
  const ev = baseSympla({
    end_date: '2026-12-20T09:00:00-03:00',
  });
  const exp = computeSymplaEventExpiresAt(ev);
  assert.equal(exp.toISOString(), '2026-12-20T12:00:00.000Z');
});