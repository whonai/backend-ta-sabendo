import { describe, expect, it } from '@jest/globals';
import { pickIngresseScheduleFromSessions } from '../src/services/motor-ingresse/ingresseDateParse';
import { ingresseLocationFromPlace } from '../src/services/motor-ingresse/ingresseLocation';
import {
  normalizeIngresseEventFromHit,
  parseIngresseListingCardFromHit,
} from '../src/services/motor-ingresse/parseIngresseSearchResponse';
import { ingresseEventPublicUrl } from '../src/services/motor-ingresse/ingresseUrl';
import { isIngresseEventDocComplete } from '../src/services/motor-ingresse/ingresseMongoDetailCache';
import { parseIngresseEventDetailPage } from '../src/services/motor-ingresse/parseIngresseEventDetailPage';
import {
  resolveIngresseCollectScopes,
  resolveIngresseCollectUfs,
} from '../src/services/motor-ingresse/resolveIngresseCollectScopes';

const SEARCH_HIT = {
  id: 98587,
  slug: 'translado-universo-parallelo-2027',
  title: 'TRASLADO UNIVERSO PARALLELO 2027',
  description: '<p>Traslado oficial com saída de Salvador.</p>',
  status: { name: 'published' },
  sessions: [
    { dateTime: '2026-12-25T23:00:00+00:00', id: 140641 },
    { dateTime: '2027-01-04T20:00:00+00:00', id: 140642 },
  ],
  place: {
    name: 'Pratigi',
    city: 'Cairu',
    state: 'BA',
    street: 'Estrada para Pratigi',
    zip: '45420-000',
    latitude: -13.512071,
    longitude: -38.926344,
    location: { lat: -13.512071, lon: -38.926344 },
  },
  poster: {
    large: 'https://kraken.ingresse.com/event/posters/98587/large/poster.jpg',
  },
  categories: [{ name: 'Festa' }],
};

describe('motor-ingresse', () => {
  it('parseIngresseListingCardFromHit monta URL pública', () => {
    const card = parseIngresseListingCardFromHit(SEARCH_HIT);
    expect(card?.externalId).toBe('98587');
    expect(card?.sourceUrl).toBe(
      ingresseEventPublicUrl(98587, 'translado-universo-parallelo-2027')
    );
  });

  it('pickIngresseScheduleFromSessions respeita janela', () => {
    const schedule = pickIngresseScheduleFromSessions(SEARCH_HIT.sessions, {
      fromYmd: '2026-12-01',
      toYmd: '2027-02-06',
    });
    expect(schedule?.start.toISOString()).toBe('2026-12-25T23:00:00.000Z');
    expect(schedule?.end?.toISOString()).toBe('2027-01-04T20:00:00.000Z');
  });

  it('ingresseLocationFromPlace normaliza distrito turístico Pratigi → Cairu', () => {
    const loc = ingresseLocationFromPlace(SEARCH_HIT.place);
    expect(loc.municipalityName).toBe('Cairu');
    expect(loc.stateUf).toBe('BA');
    expect(loc.citySlug).toBe('cairu-ba');
  });

  it('normalizeIngresseEventFromHit produz evento com coords', () => {
    const event = normalizeIngresseEventFromHit(SEARCH_HIT, {
      fromYmd: '2026-12-01',
      toYmd: '2027-02-06',
    });
    expect(event?.description).toContain('Traslado oficial');
    expect(event?.lat).toBeCloseTo(-13.512, 2);
    expect(event?.imageUrl).toContain('poster.jpg');
  });

  it('isIngresseEventDocComplete exige artistas e descrição', () => {
    expect(
      isIngresseEventDocComplete({
        startDate: new Date('2026-12-25T20:00:00.000Z'),
        venueName: 'Pratigi',
        address: 'Estrada, Cairu - BA',
        imageUrl: 'https://example.com/poster.jpg',
        description: 'Descrição',
        artists: ['Banda Teste'],
        citySlug: 'cairu-ba',
      })
    ).toBe(true);
  });

  it('resolveIngresseCollectScopes: Salvador no campo UFs → só salvador@BA', () => {
    const env = { INGRESSE_UFS: 'Salvador' } as NodeJS.ProcessEnv;
    expect(resolveIngresseCollectUfs(env)).toEqual(['BA']);
    expect(resolveIngresseCollectScopes(env)).toEqual([
      { label: 'salvador@BA', stateUf: 'BA', city: 'salvador' },
    ]);
  });

  it('resolveIngresseCollectScopes: cidade + UF explícita só naquela UF', () => {
    const env = {
      INGRESSE_UFS: 'BA',
      INGRESSE_CITIES: 'Feira de Santana',
    } as NodeJS.ProcessEnv;
    expect(resolveIngresseCollectUfs(env)).toEqual(['BA']);
    expect(resolveIngresseCollectScopes(env)).toEqual([
      { label: 'feira-de-santana@BA', stateUf: 'BA', city: 'feira-de-santana' },
    ]);
  });

  it('resolveIngresseCollectScopes: UF inválida sozinha → 27 UFs', () => {
    const env = { INGRESSE_UFS: 'XX' } as NodeJS.ProcessEnv;
    expect(resolveIngresseCollectScopes(env).length).toBe(27);
  });

  it('parseIngresseEventDetailPage lê og:description quando presente', () => {
    const html = `<html><head>
      <meta property="og:description" content="Show na arena" />
      <meta property="og:image" content="https://cdn.example.com/flyer.jpg" />
      <script type="application/ld+json">{"@type":"Event","geo":{"latitude":-12.9,"longitude":-38.4}}</script>
    </head></html>`;
    const detail = parseIngresseEventDetailPage(html);
    expect(detail.description).toBe('Show na arena');
    expect(detail.imageUrl).toContain('flyer.jpg');
    expect(detail.lat).toBeCloseTo(-12.9, 1);
  });
});