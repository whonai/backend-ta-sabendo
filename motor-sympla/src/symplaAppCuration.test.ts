import assert from 'node:assert/strict';
import test from 'node:test';
import {
  rejectSymplaEventForAppCuration,
  symplaBlacklistFilterReason,
  symplaTitleMatchesKeywordBlacklist,
} from './symplaAppCuration.js';
import type { NormalizedSymplaEvent } from './types.js';

const base = (overrides: Partial<NormalizedSymplaEvent>): NormalizedSymplaEvent => ({
  external_id: '1',
  source: 'sympla',
  title: 'Festa na cidade',
  start_date: '2025-12-20T22:00:00-03:00',
  end_date: null,
  venue_name: 'Local',
  address: 'Rua Exemplo 10, Feira de Santana, BA',
  latitude: -12.25,
  longitude: -38.96,
  coordinates: [-38.96, -12.25],
  image_url: null,
  is_free: false,
  is_online: false,
  sympla_category: 'Festas e Shows',
  app_category: 'shows',
  ticket_url: 'https://www.sympla.com.br/evento/x/1',
  scraped_at: '2025-12-05T00:00:00.000Z',
  city_slug: 'feira-de-santana-ba',
  ...overrides,
});

test('blacklist conservadora só medical/corporate', () => {
  assert.equal(symplaTitleMatchesKeywordBlacklist('Grande Seminário de Vendas'), false);
  assert.equal(symplaTitleMatchesKeywordBlacklist('VI Jornada Médica de Cardiologia'), true);
  assert.equal(symplaTitleMatchesKeywordBlacklist('Webinar de Compliance'), true);
});

test('aceita festa em categoria permitida', () => {
  assert.equal(rejectSymplaEventForAppCuration(base({})), null);
});

test('aceita religiao e workshop presencial', () => {
  assert.equal(
    rejectSymplaEventForAppCuration(base({ sympla_category: 'Religião e Espiritualidade' })),
    null
  );
  assert.equal(rejectSymplaEventForAppCuration(base({ title: 'Workshop de Excel' })), null);
});

test('rejeita online', () => {
  assert.equal(rejectSymplaEventForAppCuration(base({ is_online: true })), 'online_event');
});

test('quarentena para jornada médica', () => {
  assert.equal(
    symplaBlacklistFilterReason(base({ title: 'Congresso Médico de Ortopedia' })),
    'blacklist:corporate_medical'
  );
});

test('aceita show com categoria fora da antiga whitelist', () => {
  assert.equal(
    rejectSymplaEventForAppCuration(
      base({
        title: 'MARIA RITA: REDESCOBRIR VOL.2',
        sympla_category: 'Música ao vivo',
      })
    ),
    null
  );
  assert.equal(
    rejectSymplaEventForAppCuration(
      base({
        title: "Harry's Club - Forever Young Party",
        sympla_category: null,
      })
    ),
    null
  );
  assert.equal(
    rejectSymplaEventForAppCuration(
      base({ title: 'Espetáculo Teatral', sympla_category: 'Entretenimento' })
    ),
    null
  );
});