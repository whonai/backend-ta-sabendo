import { describe, expect, it } from '@jest/globals';
import {
  parseBilheteriaDigitalListingDateText,
  parseBilheteriaDigitalHmFromText,
} from '../src/services/motor-bilheteria-digital/bilheteriaDigitalDateParse';
import { parseBilheteriaDigitalCityLine } from '../src/services/motor-bilheteria-digital/bilheteriaDigitalLocation';
import { parseBilheteriaDigitalEventDetailPage } from '../src/services/motor-bilheteria-digital/parseBilheteriaDigitalEventDetailPage';
import { parseBilheteriaDigitalListingPage } from '../src/services/motor-bilheteria-digital/parseBilheteriaDigitalListingPage';
import { mapBilheteriaDigitalEventToEventDraft } from '../src/services/motor-bilheteria-digital/mapBilheteriaDigitalEventToEventDoc';
import { isBilheteriaDigitalEventDocComplete } from '../src/services/motor-bilheteria-digital/bilheteriaDigitalMongoDetailCache';
import { bilheteriaDigitalExternalIdFromSlug } from '../src/services/motor-bilheteria-digital/bilheteriaDigitalUrl';

const LISTING_SNIPPET = `
<ul class="area-item-evento">
<li class="box-li-evento">
  <a href="/som-de-jorge-25-de-dezembro">
    <figure><img data-src="https://s3.amazonaws.com/assets.bilheteriadigital/eventos/71337a.jpg"></figure>
    <ul class="info-evento-thumb">
      <li>
        <p class="titulo-evento-thumb">SOM DE JORGE</p>
        <p class="data-evento-thumb">25 de Dezembro</p>
        <div class="cidade-box-evento">Salvador - BA</div>
        <div class="local-box-evento"> CHACARA BALUARTE</div>
      </li>
    </ul>
  </a>
</li>
</ul>
`;

const DETAIL_SNIPPET = `
<input type="hidden" id="bd-web-tracker-id" value="71337">
<h1 class="title">SOM DE JORGE</h1>
<div class="topo-data-group"><div class="topo-data"><span class="data">25</span><span class="mes">Dez</span></div></div>
<h3 class="textinfo">Salvador - BA<br/><span class="small">CHACARA BALUARTE</span><br/><span class="topo-dia-hora">Sexta às 15:00</span></h3>
<input type='hidden' name='coordenadas' id='coordenadas' value='-12.9630087,-38.50242249999'>
<meta property="og:image" content="https://s3.amazonaws.com/assets.bilheteriadigital/eventos/71337e.jpg">
<div class="conteudo-longo-texto">Horário: 15h</div>
<div class="badge-valor">A PARTIR DE R$ 80,00</div>
<div data-ingresso-valor="80"></div>
`;

describe('motor-bilheteria-digital', () => {
  it('parseBilheteriaDigitalListingDateText trata virada de ano', () => {
    const ref = new Date('2025-12-22T12:00:00-03:00');
    const dez = parseBilheteriaDigitalListingDateText('25 de Dezembro', ref);
    expect(dez?.start.getFullYear()).toBe(2025);

    const jan = parseBilheteriaDigitalListingDateText('09 de Janeiro', ref);
    expect(jan?.start.getFullYear()).toBe(2026);
  });

  it('parseBilheteriaDigitalListingDateText lê intervalo', () => {
    const ref = new Date('2025-12-22T12:00:00-03:00');
    const range = parseBilheteriaDigitalListingDateText('29 de Dezembro a 05 de Janeiro', ref);
    expect(range?.end?.getMonth()).toBe(0);
    expect(range?.end?.getDate()).toBe(5);
  });

  it('parseBilheteriaDigitalHmFromText lê 15h e 15:00', () => {
    expect(parseBilheteriaDigitalHmFromText('Sexta às 15:00')?.hour).toBe(15);
    expect(parseBilheteriaDigitalHmFromText('Horário: 15h')?.minute).toBe(0);
  });

  it('parseBilheteriaDigitalListingPage extrai card', () => {
    const cards = parseBilheteriaDigitalListingPage(LISTING_SNIPPET, 'BA');
    expect(cards).toHaveLength(1);
    expect(cards[0]!.slugExternalId).toBe('som-de-jorge-25-de-dezembro');
    expect(cards[0]!.cityLine).toBe('Salvador - BA');
  });

  it('parseBilheteriaDigitalEventDetailPage lê id, horário e coords', () => {
    const detail = parseBilheteriaDigitalEventDetailPage(DETAIL_SNIPPET, {
      dateText: '25 de Dezembro',
      cityLine: 'Salvador - BA',
    });
    expect(detail.eventoId).toBe('71337');
    expect(detail.schedule?.timeTbd).toBe(false);
    // 15h em America/Bahia (UTC-3), independente do fuso da máquina.
    expect(detail.schedule?.date.getUTCHours()).toBe(18);
    expect(detail.lat).toBeCloseTo(-12.963, 2);
    expect(detail.priceText).toContain('80');
  });

  it('parseBilheteriaDigitalCityLine gera citySlug padrão', () => {
    expect(parseBilheteriaDigitalCityLine('Salvador - BA').citySlug).toBe('salvador-ba');
  });

  it('bilheteriaDigitalExternalIdFromSlug normaliza path', () => {
    expect(bilheteriaDigitalExternalIdFromSlug('SOM-DE-JORGE')).toBe('som-de-jorge');
  });

  it('isBilheteriaDigitalEventDocComplete exige startDate, local, imagem, descrição e artistas', () => {
    expect(
      isBilheteriaDigitalEventDocComplete({
        startDate: '2025-12-25T15:00:00.000Z',
        venueName: 'Chácara Baluarte',
        imageUrl: 'https://cdn.example/flyer.jpg',
        description: 'Atrações: Banda Example',
        artists: ['Banda Example'],
      })
    ).toBe(true);
    expect(
      isBilheteriaDigitalEventDocComplete({
        startDate: '2025-12-25T15:00:00.000Z',
        venueName: 'Local a confirmar',
        imageUrl: 'https://cdn.example/flyer.jpg',
        description: 'Atrações: Banda Example',
        artists: ['Banda Example'],
      })
    ).toBe(false);
    expect(
      isBilheteriaDigitalEventDocComplete({
        startDate: '2025-12-25T15:00:00.000Z',
        address: 'Rua Exemplo, 1',
        imageUrl: '',
        description: 'Atrações: Banda Example',
        artists: ['Banda Example'],
      })
    ).toBe(false);
    expect(
      isBilheteriaDigitalEventDocComplete({
        startDate: '2025-12-25T15:00:00.000Z',
        venueName: 'Chácara Baluarte',
        imageUrl: 'https://cdn.example/flyer.jpg',
        artists: ['Banda Example'],
      })
    ).toBe(false);
    expect(
      isBilheteriaDigitalEventDocComplete({
        startDate: '2025-12-25T15:00:00.000Z',
        venueName: 'Chácara Baluarte',
        imageUrl: 'https://cdn.example/flyer.jpg',
        description: 'Line-up: Banda Example',
      })
    ).toBe(false);
    expect(
      isBilheteriaDigitalEventDocComplete({
        citySlug: 'caraiva-ba',
        startDate: '2025-12-25T15:00:00.000Z',
        venueName: 'Praça',
        imageUrl: 'https://cdn.example/flyer.jpg',
        description: 'Atrações: Banda Example',
        artists: ['Banda Example'],
      })
    ).toBe(false);
    expect(
      isBilheteriaDigitalEventDocComplete({
        citySlug: 'porto-seguro-ba',
        startDate: '2025-12-25T15:00:00.000Z',
        venueName: 'Praça',
        imageUrl: 'https://cdn.example/flyer.jpg',
        description: 'Atrações: Banda Example',
        artists: ['Banda Example'],
      })
    ).toBe(true);
  });

  it('mapBilheteriaDigitalEventToEventDraft segue contrato', async () => {
    process.env.BILHETERIA_DIGITAL_DRY_RUN = '1';
    const mapped = await mapBilheteriaDigitalEventToEventDraft(
      {
        externalId: '71337',
        title: 'Som de Jorge',
        description: 'Show',
        date: new Date('2025-12-25T15:00:00-03:00'),
        timeTbd: false,
        cityLine: 'Salvador - BA',
        municipalityName: 'Salvador',
        stateUf: 'BA',
        citySlug: 'salvador-ba',
        venueName: 'Chácara Baluarte',
        address: 'Chácara Baluarte, Salvador - BA',
        lat: -12.96,
        lng: -38.5,
        sourceUrl: 'https://www.bilheteriadigital.com/som-de-jorge-25-de-dezembro',
        priceText: 'A partir de R$ 80,00',
        isFree: false,
      },
      new Date().toISOString()
    );
    expect(mapped.outcome).toBe('published');
    expect(mapped.draft.source).toBe('bilheteria_digital');
    expect(mapped.draft.externalId).toBe('71337');
    expect(mapped.draft.citySlug).toBe('salvador-ba');
    delete process.env.BILHETERIA_DIGITAL_DRY_RUN;
  });
});