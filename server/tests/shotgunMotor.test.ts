import { describe, expect, it } from '@jest/globals';
import { parseShotgunCityListingFromPayload } from '../src/services/motor-shotgun/parseShotgunCityListing';
import { parseShotgunEventDetailPage } from '../src/services/motor-shotgun/parseShotgunEventDetailPage';
import { normalizeShotgunMunicipality } from '../src/services/motor-shotgun/shotgunLocation';
import { parseShotgunIsoDateTime, shotgunTimeLikelyTbd } from '../src/services/motor-shotgun/shotgunDateParse';
import { mapShotgunEventToEventDraft } from '../src/services/motor-shotgun/mapShotgunEventToEventDoc';
import { isShotgunEventDocComplete } from '../src/services/motor-shotgun/shotgunMongoDetailCache';
import { resolveShotgunCollectCities } from '../src/services/motor-shotgun/resolveShotgunCollectCities';
import type { ShotgunNormalizedEvent } from '../src/services/motor-shotgun/types';

const API_LISTING_PAYLOAD = {
  data: {
    events: [
      {
        id: 595999,
        slug: 'jazz-midrash-takeover-night',
        name: 'Jazz Midrash Takeover Night',
        startTime: '2026-01-16T22:00:00.000Z',
        venueName: 'Casa da Música',
        city: 'Salvador',
        citySlug: 'salvador',
        priceAmount: 25,
        priceCurrency: 'BRL',
        imageUrl: 'https://res.cloudinary.com/shotgun/image/upload/v1/cover.jpg',
        url: 'https://shotgun.live/pt-br/events/jazz-midrash-takeover-night',
      },
    ],
  },
};

const DETAIL_JSON_LD = `
<script type="application/ld+json">
{
  "@context": "https://schema.org",
  "@type": "Event",
  "name": "Blessed em Salvador",
  "startDate": "2027-01-08T01:00:00.000Z",
  "endDate": "2027-01-09T04:00:00.000Z",
  "description": "Noite com tribal house e convidados.",
  "url": "https://shotgun.live/pt-br/events/blessed-salvador",
  "image": "https://res.cloudinary.com/shotgun/image/upload/v1/blessed.jpg",
  "location": {
    "@type": "Place",
    "name": "SAN",
    "address": {
      "@type": "PostalAddress",
      "streetAddress": "Rua das Laranjeiras, 42",
      "addressLocality": "Trancoso",
      "addressRegion": "BA"
    },
    "geo": {
      "@type": "GeoCoordinates",
      "latitude": -16.6062,
      "longitude": -39.0649
    }
  },
  "performer": [
    { "@type": "MusicGroup", "name": "DJ Killa" },
    { "@type": "MusicGroup", "name": "MC Bôra" }
  ]
}
</script>
`;

describe('motor-shotgun', () => {
  it('parseShotgunCityListingFromPayload extrai cards da API', () => {
    const cards = parseShotgunCityListingFromPayload(API_LISTING_PAYLOAD, 'salvador');
    expect(cards).toHaveLength(1);
    expect(cards[0]!.externalId).toBe('595999');
    expect(cards[0]!.eventSlug).toBe('jazz-midrash-takeover-night');
    expect(cards[0]!.title).toBe('Jazz Midrash Takeover Night');
  });

  it('parseShotgunEventDetailPage lê JSON-LD, artistas e distrito turístico', () => {
    const detail = parseShotgunEventDetailPage(DETAIL_JSON_LD, { listingCitySlug: 'trancoso' });
    expect(detail?.raw.title).toBe('Blessed em Salvador');
    expect(detail?.lineupArtistNames).toEqual(expect.arrayContaining(['DJ Killa', 'MC Bôra']));
    expect(detail?.municipalityName).toBe('Porto Seguro');
    expect(detail?.citySlug).toContain('porto-seguro');
    expect(detail?.raw.lat).toBeCloseTo(-16.6062, 3);
  });

  it('normalizeShotgunMunicipality mapeia Caraíva para Porto Seguro', () => {
    const geo = normalizeShotgunMunicipality({
      municipalityName: 'Caraíva',
      stateUf: 'BA',
      listingCitySlug: 'caraiva',
    });
    expect(geo.municipalityName).toBe('Porto Seguro');
    expect(geo.citySlug).toBe('porto-seguro-ba');
  });

  it('parseShotgunIsoDateTime e timeTbd', () => {
    const d = parseShotgunIsoDateTime('2027-01-08T01:00:00.000Z');
    expect(d?.getUTCHours()).toBe(1);
    expect(shotgunTimeLikelyTbd('2027-01-08T00:00:00.000Z', d!)).toBe(true);
  });

  it('resolveShotgunCollectCities respeita SHOTGUN_CITIES e SHOTGUN_UFS', () => {
    expect(
      resolveShotgunCollectCities({ SHOTGUN_CITIES: 'salvador,rio-de-janeiro' } as NodeJS.ProcessEnv)
    ).toEqual(['salvador', 'rio-de-janeiro']);
    const ba = resolveShotgunCollectCities({ SHOTGUN_UFS: 'BA' } as NodeJS.ProcessEnv);
    expect(ba).toContain('salvador');
    expect(ba).toContain('trancoso');
  });

  it('isShotgunEventDocComplete exige description, image, artists e citySlug oficial', () => {
    expect(
      isShotgunEventDocComplete({
        startDate: new Date('2027-01-08T01:00:00.000Z'),
        venueName: 'SAN',
        address: 'Rua X, Salvador - BA',
        imageUrl: 'https://img',
        description: 'Descrição',
        artists: ['DJ X'],
        citySlug: 'caraiva-ba',
      })
    ).toBe(false);
    expect(
      isShotgunEventDocComplete({
        startDate: new Date('2027-01-08T01:00:00.000Z'),
        venueName: 'SAN',
        imageUrl: 'https://img',
        description: 'Descrição',
        artists: ['DJ X'],
        citySlug: 'porto-seguro-ba',
      })
    ).toBe(true);
  });

  it('mapShotgunEventToEventDraft combina lineup e heurística de título', async () => {
    const prevDry = process.env.SHOTGUN_DRY_RUN;
    process.env.SHOTGUN_DRY_RUN = '1';
    const event: ShotgunNormalizedEvent = {
      externalId: '595999',
      eventSlug: 'jazz-midrash-takeover-night',
      title: 'Jazz Night com Liniker',
      description: 'Line-up especial na orla.',
      date: new Date('2027-01-08T01:00:00.000Z'),
      timeTbd: false,
      municipalityName: 'Salvador',
      stateUf: 'BA',
      citySlug: 'salvador-ba',
      venueName: 'Casa da Música',
      address: 'Casa da Música, Salvador - BA',
      imageUrl: 'https://img',
      sourceUrl: 'https://shotgun.live/pt-br/events/jazz-midrash-takeover-night',
      isFree: false,
      priceText: 'R$ 25',
      lineupArtistNames: ['DJ Killa'],
    };
    const mapped = await mapShotgunEventToEventDraft(event, new Date().toISOString());
    expect(mapped.outcome).toBe('published');
    expect(mapped.draft.source).toBe('shotgun');
    const artists = mapped.draft.artists as string[];
    expect(artists).toEqual(expect.arrayContaining(['DJ Killa']));
    process.env.SHOTGUN_DRY_RUN = prevDry;
  });
});