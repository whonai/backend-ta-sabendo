import fs from 'fs';
import path from 'path';
import * as cheerio from 'cheerio';
import {
  isTicketmakerPrivateGuestPage,
  parseTicketmakerEventDetailPage,
  readTicketmakerDetailDescriptionText,
} from '../src/services/motor-ticketmaker/parseTicketmakerEventDetail';
import { parseTicketmakerListingFragment } from '../src/services/motor-ticketmaker/parseTicketmakerListingFragment';
import { ticketmakerLocationMatchesTargetCities } from '../src/services/motor-ticketmaker/ticketmakerCityFilter';

const DETAIL_FIXTURE = `
<link rel="canonical" href="https://vendas.ticketmaker.com.br/evento/e-a-bahia-vida-baco-oh-kanalha/29563-317" />
<meta property="og:title" content="Compre seu Ingresso - É a Bahia Vida - Baco &amp; Oh Kanalha" />
<meta property="og:image" content="https://organizador.ticketmaker.com.br/Content/Banner/x.jpeg" />
<h2 class="h3 u-heading-v1__title g-font-weight-700">É a Bahia Vida - Baco &amp; Oh Kanalha</h2>
<i class="fa fa-calendar"></i><span class="g-ml-10">19/12/2026 21:00</span><b>-</b> 20/12/2026 06:00
<i class="fa fa-map-marker"></i><span class="g-ml-10">Alto do Andu - Salvador/BA</span>
<br />
<i class="fa fa-users"></i><span class="g-ml-10">Classificação Etária: 18 anos</span>
<iframe src="https://www.google.com/maps/embed?pb=!1m18!1m12!1m3!1d1374!2d-38.423116!3d-12.952832"></iframe>
<input name="qtdItem" data-itemValor="99" />
`;

const LISTING_FIXTURE = `
<div class="card-hover">
  <a href="https://vendas.ticketmaker.com.br/evento/salvador-beach-club-day-use/29507-1180?utm_source=x" class="stretched-link"></a>
  <img src="https://organizador.ticketmaker.com.br/banner.png" />
  <h4>Salvador Beach Club - Day Use</h4>
  <motion />
  <motion />
  <div class="card-start"><span><i class="fas fa-map-marker-alt"></i> Salvador Beach Club - Salvador/BA</span></div>
  <div class="card-start"><span>18 Dez</span></div>
</div>
`;

describe('ticketmaker parsers', () => {
  it('parseia detalhe mínimo', () => {
    const detail = parseTicketmakerEventDetailPage(
      DETAIL_FIXTURE,
      'https://vendas.ticketmaker.com.br/evento/e-a-bahia-vida-baco-oh-kanalha/29563-317'
    );
    expect(detail).not.toBeNull();
    expect(detail!.title.toLowerCase()).toContain('bahia vida');
    expect(detail!.sourceUrl).not.toContain('utm_');
    expect(detail!.locationText).toMatch(/Salvador\/BA/i);
    expect(detail!.lat).toBeCloseTo(-12.952832, 3);
  });

  it('detecta página de link privado (sem detalhe do evento)', () => {
    const privateHtml =
      '<form action="/Home/ValidarDocumento"><h2>Identifique-se</h2>Link exclusivo</form>';
    expect(isTicketmakerPrivateGuestPage(privateHtml)).toBe(true);
    expect(parseTicketmakerEventDetailPage(privateHtml, 'https://vendas.ticketmaker.com.br/x/1-1')).toBeNull();
  });

  it('lê descrição integral do fixture depois-da-fe-edicao-bonfim-2027', () => {
    const html = fs.readFileSync(
      path.join(
        __dirname,
        '../fixtures/ticketmaker/depois-da-fe-edicao-bonfim-2027.html'
      ),
      'utf8'
    );
    const detail = parseTicketmakerEventDetailPage(
      html,
      'https://vendas.ticketmaker.com.br/evento/depois-da-fe-edicao-bonfim-2027/29812-441'
    );
    expect(detail).not.toBeNull();
    expect(detail!.title).toMatch(/Depois da Fé/i);
    expect(detail!.description.length).toBeGreaterThan(80);
    expect(detail!.description).toMatch(/Atrações/i);
    expect(detail!.description).toMatch(/Trio Elétrico Depois da Fé/i);
    expect(detail!.description).not.toBe(detail!.title);

    const $ = cheerio.load(html);
    const full = readTicketmakerDetailDescriptionText($, detail!.title);
    expect(full).toMatch(/Filhos de Gandhy/i);
  });

  it('filtra listagem para Salvador', () => {
    const stubs = parseTicketmakerListingFragment(LISTING_FIXTURE);
    expect(stubs).toHaveLength(1);
    expect(stubs[0]!.externalId).toBe('29507-1180');
    expect(ticketmakerLocationMatchesTargetCities(stubs[0]!.locationText)).toBe(true);
  });
});