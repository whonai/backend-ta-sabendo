import { describe, expect, it } from '@jest/globals';
import {
  parsePidaCompactDateToken,
  parsePidaDetailDateText,
} from '../src/services/motor-pida/pidaDateParse';
import { stripPidaViewsSuffix } from '../src/services/motor-pida/pidaLocationText';
import { parsePidaEventDetailPage } from '../src/services/motor-pida/parsePidaEventDetailPage';
import { parsePidaEventosListingPage } from '../src/services/motor-pida/parsePidaEventosListingPage';
import { mapPidaEventToEventDraft } from '../src/services/motor-pida/mapPidaEventToEventDoc';
import { pidaExternalIdFromEventUrl } from '../src/services/motor-pida/pidaUrl';

const LISTING_SNIPPET = `
<figure class="eventos">
  <a href="javascript:void(0);" class="share share-all" data-rel-url="https://www.pida.com.br/evento/ile-aiye-heranca-de-batuque"></a>
  <a href="https://www.pida.com.br/evento/ile-aiye-heranca-de-batuque">
    <img src="/fotos/pida_eventos/3386/IMAGEM_EVENTO_0.jpg" />
    <figcaption>
      <span class="data"><b>25</b>Dez</span>
      <h2>Ilê Aiyê - Herança de Batuque</h2>
      <div class="detalhes">Pelourinho <span class="views">893 visualizações</span></div>
    </figcaption>
  </a>
</figure>
`;

const DETAIL_SNIPPET = `
<main>
  <section class="destaque">
    <span class="detalhes">25/12/2026</span>
    <h2>Ilê Aiyê - Herança de Batuque</h2>
  </section>
  <section class="page-evento-nova">
    <p>Show a partir das 17h30 no Pelourinho.</p>
    <a href="https://ingressosimples.com.br/evento-1020-heranca-de-batuque">Ingressos</a>
  </section>
</main>
`;

describe('motor-pida', () => {
  it('parsePidaCompactDateToken lê DDMmm e ajusta ano para janeiro', () => {
    const ref = new Date('2025-12-22T12:00:00-03:00');
    const dez = parsePidaCompactDateToken('25Dez', ref);
    expect(dez).not.toBeNull();
    expect(dez!.date.getFullYear()).toBe(2025);
    expect(dez!.date.getMonth()).toBe(11);

    const jan = parsePidaCompactDateToken('05Jan', ref);
    expect(jan).not.toBeNull();
    expect(jan!.date.getFullYear()).toBe(2026);
    expect(jan!.timeTbd).toBe(true);
  });

  it('stripPidaViewsSuffix remove contagem de visualizações', () => {
    expect(stripPidaViewsSuffix('Pelourinho 893 visualizações')).toBe('Pelourinho');
  });

  it('parsePidaEventosListingPage extrai card', () => {
    const cards = parsePidaEventosListingPage(LISTING_SNIPPET);
    expect(cards).toHaveLength(1);
    expect(cards[0]!.externalId).toBe('ile-aiye-heranca-de-batuque');
    expect(cards[0]!.title).toContain('Ilê Aiyê');
    expect(cards[0]!.locationText).toBe('Pelourinho');
    expect(cards[0]!.imageUrl).toContain('IMAGEM_EVENTO_0.jpg');
  });

  it('parsePidaEventDetailPage lê data, descrição e ingresso', () => {
    const detail = parsePidaEventDetailPage(DETAIL_SNIPPET);
    expect(detail.schedule?.date.getFullYear()).toBe(2026);
    expect(detail.schedule?.timeTbd).toBe(false);
    expect(detail.description).toContain('17h30');
    expect(detail.ticketUrl).toContain('ingressosimples');
  });

  it('pidaExternalIdFromEventUrl usa slug estável', () => {
    expect(pidaExternalIdFromEventUrl('https://www.pida.com.br/evento/baile-da-santinha-2027')).toBe(
      'baile-da-santinha-2027'
    );
  });

  it('mapPidaEventToEventDraft segue contrato do app', async () => {
    const when = new Date('2026-12-25T17:30:00-03:00');
    process.env.PIDA_DRY_RUN = '1';
    const mapped = await mapPidaEventToEventDraft(
      {
        externalId: 'ile-aiye-heranca-de-batuque',
        title: 'Ilê Aiyê - Herança de Batuque',
        description: 'Natal no Pelourinho.',
        date: when,
        timeTbd: false,
        locationText: 'Pelourinho',
        sourceUrl: 'https://www.pida.com.br/evento/ile-aiye-heranca-de-batuque',
        ticketUrl: 'https://ingressosimples.com.br/evento-1020',
        isFree: false,
        imageUrl: 'https://www.pida.com.br/fotos/pida_eventos/3386/IMAGEM_EVENTO_0.jpg',
      },
      '2026-12-15T18:00:00.000Z'
    );
    expect(mapped.outcome).toBe('published');
    expect(mapped.draft.source).toBe('pida');
    expect(mapped.draft.externalId).toBe('ile-aiye-heranca-de-batuque');
    expect(mapped.draft.citySlug).toBe('salvador-ba');
    delete process.env.PIDA_DRY_RUN;
  });
});