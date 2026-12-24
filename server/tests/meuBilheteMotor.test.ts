import { describe, expect, it } from '@jest/globals';
import { isEventScheduleInIngestCollectHorizon } from '../src/services/events/ingestCollectHorizon';
import { isMeuBilheteEventDocCacheHit } from '../src/services/motor-meubilhete/meuBilheteMongoDetailCache';
import {
  normalizeMeuBilheteEventFromRaw,
  parseMeuBilhetePublicListingPayload,
} from '../src/services/motor-meubilhete/parseMeuBilhetePublicApi';
import { minTicketPriceFromMeuBilheteSectors } from '../src/services/motor-meubilhete/parseMeuBilheteTicketPrices';
import { meuBilheteCleanTicketUrl } from '../src/services/motor-meubilhete/meuBilheteUrl';
import {
  buildMeuBilheteSiteConfigFromJson,
  meuBilhetePreferBrowserSession,
  parseApiBaseUrlFromMeuBilheteSiteHtml,
} from '../src/services/motor-meubilhete/meuBilheteHttp';
import { parseMeuBilheteConfigFieldsFromHtml } from '../src/services/motor-meubilhete/parseMeuBilheteEmbeddedPage';
import {
  extractMeuBilheteEventLinksFromHtml,
  isMeuBilheteExcludedListingPath,
} from '../src/services/motor-meubilhete/meuBilheteListingDom';
import { buildMeuBilheteDefaultSiteConfig } from '../src/services/motor-meubilhete/meuBilheteHttp';

const SAMPLE_LISTING: unknown[] = [
  {
    id: '550e8400-e29b-41d4-a716-446655440000',
    name: 'Festival Exemplo',
    subname: 'Arena Central',
    description: '<p>Show com <strong>DJ Alpha</strong></p>',
    city: 'Salvador',
    uf: 'BA',
    state: 'Bahia',
    address: 'Arena Central, Salvador - BA',
    startDate: '2026-01-10T20:00:00.000Z',
    endDate: '2026-01-11T04:00:00.000Z',
    slugs: ['festival-exemplo-2026'],
    imageWeb: 'https://static.example/event-web.jpg',
    visibility: 'Public',
    status: 'active',
    eventCategory: { category: { name: 'Música' } },
    tags: [{ tag: 'DJ Beta' }],
  },
];

describe('motor-meubilhete', () => {
  it('parseMeuBilhetePublicListingPayload extrai card e URL sem utm', () => {
    const cards = parseMeuBilhetePublicListingPayload(
      SAMPLE_LISTING,
      'https://www.meubilhete.com.br'
    );
    expect(cards).toHaveLength(1);
    expect(cards[0]!.externalId).toBe('festival-exemplo-2026');
    expect(cards[0]!.sourceUrl).toBe(
      'https://www.meubilhete.com.br/festival-exemplo-2026'
    );
  });

  it('normalizeMeuBilheteEventFromRaw preenche geo, artistHints e preço', () => {
    const event = normalizeMeuBilheteEventFromRaw(
      SAMPLE_LISTING[0] as Record<string, unknown>,
      'https://www.meubilhete.com.br',
      { priceMin: 45, priceText: 'A partir de R$ 45', isFree: false }
    );
    expect(event?.stateUf).toBe('BA');
    expect(event?.citySlug).toContain('salvador');
    expect(event?.artistHints).toEqual(expect.arrayContaining(['DJ Beta']));
    expect(event?.categoryNames).toContain('Música');
    expect(event?.priceMin).toBe(45);
  });

  it('meuBilheteCleanTicketUrl remove utm_*', () => {
    const clean = meuBilheteCleanTicketUrl(
      'https://www.meubilhete.com.br/festival?utm_source=ig&utm_medium=stories&cupom=10'
    );
    expect(clean).toContain('cupom=10');
    expect(clean).not.toContain('utm_source');
  });

  it('minTicketPriceFromMeuBilheteSectors calcula mínimo e gratuidade', () => {
    const priced = minTicketPriceFromMeuBilheteSectors([
      {
        tickets: [
          { type: 'full', canSell: true, lot: { price: 80 } },
          { type: 'full', canSell: true, lot: { price: 45 } },
        ],
      },
    ]);
    expect(priced.priceMin).toBe(45);

    const free = minTicketPriceFromMeuBilheteSectors([
      { tickets: [{ type: 'Courtesy', canSell: true, lot: { price: 0 } }] },
    ]);
    expect(free.isFree).toBe(true);
  });

  it('isEventScheduleInIngestCollectHorizon aceita evento em andamento', () => {
    const window = { fromYmd: '2025-12-24', toYmd: '2026-02-07' };
    const ongoingStart = new Date('2025-12-20T10:00:00-03:00');
    const ongoingEnd = new Date('2025-12-28T23:00:00-03:00');
    expect(
      isEventScheduleInIngestCollectHorizon(ongoingStart, ongoingEnd, window)
    ).toBe(true);

    const futureStart = new Date('2026-03-01T10:00:00-03:00');
    expect(isEventScheduleInIngestCollectHorizon(futureStart, null, window)).toBe(
      false
    );
  });

  it('buildMeuBilheteSiteConfigFromJson lê tokens e apiUrl no HTML', () => {
    const html = 'window.__NUXT__={apiUrl:"https://api.example.com/v2"}';
    expect(parseApiBaseUrlFromMeuBilheteSiteHtml(html)).toBe('https://api.example.com/v2');
    const cfg = buildMeuBilheteSiteConfigFromJson(
      {
        apiAccessToken: 'tok',
        apiAccessPdv: 'pdv',
        apiCompanyId: 'cid',
        site: 'https://www.meubilhete.com.br',
      },
      html
    );
    expect(cfg.apiBaseUrl).toBe('https://api.example.com/v2');
    expect(cfg.apiAccessToken).toBe('tok');
  });

  it('parseMeuBilheteConfigFieldsFromHtml extrai credenciais do bundle Nuxt', () => {
    const html =
      'apiUrl:"https://api.acessofacil.com/v2",apiAccessToken:"abc",apiAccessPdv:"pdv",apiCompanyId:"co",site:"https://www.meubilhete.com.br"';
    const fields = parseMeuBilheteConfigFieldsFromHtml(html);
    expect(fields?.apiAccessToken).toBe('abc');
    expect(fields?.apiCompanyId).toBe('co');
  });

  it('extractMeuBilheteEventLinksFromHtml ignora rotas estáticas e coleta slug de evento', () => {
    expect(isMeuBilheteExcludedListingPath('/login')).toBe(true);
    const html = `
      <a href="/festival-exemplo-2026">Festival Exemplo</a>
      <a href="/login">Entrar</a>
      <a href="https://www.meubilhete.com.br/show-baiano">Show Baiano</a>
    `;
    const links = extractMeuBilheteEventLinksFromHtml(html);
    expect(links.map((l) => l.slug).sort()).toEqual(['festival-exemplo-2026', 'show-baiano']);
  });

  it('buildMeuBilheteDefaultSiteConfig não exige /api/config', () => {
    const cfg = buildMeuBilheteDefaultSiteConfig('apiUrl:"https://api.acessofacil.com/v2"');
    expect(cfg.apiBaseUrl).toBe('https://api.acessofacil.com/v2');
    expect(cfg.apiAccessToken).toBe('');
  });

  it('meuBilhetePreferBrowserSession usa Playwright por padrão', () => {
    expect(meuBilhetePreferBrowserSession({ MEUBILHETE_BROWSER: 'false' })).toBe(false);
    expect(meuBilhetePreferBrowserSession({})).toBe(true);
  });

  it('isMeuBilheteEventDocCacheHit exige documento completo e updatedAt <24h', () => {
    const now = Date.now();
    const freshIso = new Date(now - 60_000).toISOString();
    expect(
      isMeuBilheteEventDocCacheHit(
        {
          startDate: new Date('2026-01-10'),
          venueName: 'Arena',
          address: 'Rua 1',
          imageUrl: 'https://img/x.jpg',
          description: 'Desc',
          artists: ['DJ Alpha'],
          citySlug: 'salvador-ba',
          updatedAt: freshIso,
        },
        now
      )
    ).toBe(true);

    const staleIso = new Date(now - 48 * 60 * 60 * 1000).toISOString();
    expect(
      isMeuBilheteEventDocCacheHit(
        {
          startDate: new Date('2026-01-10'),
          venueName: 'Arena',
          address: 'Rua 1',
          imageUrl: 'https://img/x.jpg',
          description: 'Desc',
          artists: ['DJ Alpha'],
          citySlug: 'salvador-ba',
          updatedAt: staleIso,
        },
        now
      )
    ).toBe(false);
  });
});