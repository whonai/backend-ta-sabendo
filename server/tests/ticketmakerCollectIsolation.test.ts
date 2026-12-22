import { collectTicketmakerEventDetails } from '../src/services/motor-ticketmaker/collectTicketmakerEventDetails';
import type { TicketmakerListingStub } from '../src/services/motor-ticketmaker/parseTicketmakerListingFragment';
import { TicketmakerHttpError } from '../src/services/motor-ticketmaker/ticketmakerHttp';

const GOOD_DETAIL_HTML = `
<link rel="canonical" href="https://vendas.ticketmaker.com.br/evento/e-a-bahia-vida-baco-oh-kanalha/29563-317" />
<meta property="og:title" content="Compre seu Ingresso - É a Bahia Vida - Baco &amp; Oh Kanalha" />
<meta property="og:image" content="https://organizador.ticketmaker.com.br/Content/Banner/x.jpeg" />
<i class="fa fa-calendar"></i><span class="g-ml-10">19/12/2026 21:00</span>
<i class="fa fa-map-marker"></i><span class="g-ml-10">Alto do Andu - Salvador/BA</span>
`;

jest.mock('../src/services/motor-ticketmaker/ticketmakerHttp', () => ({
  TicketmakerHttpError: class TicketmakerHttpError extends Error {
    status?: number;
    retryable = true;
    constructor(message: string, opts?: { status?: number }) {
      super(message);
      this.status = opts?.status;
    }
  },
  ticketmakerFetchText: jest.fn(async (url: string) => {
    if (url.includes('/invalid/')) {
      throw new TicketmakerHttpError('HTTP 404', { status: 404 });
    }
    if (url.includes('/privado/')) {
      return '<form action="/Home/ValidarDocumento"><h2>Identifique-se</h2></form>';
    }
    return GOOD_DETAIL_HTML;
  }),
}));

describe('ticketmaker collect isolation', () => {
  it('continua o lote quando uma URL de detalhe falha', async () => {
    const stubs: TicketmakerListingStub[] = [
      {
        externalId: 'bad-0-0',
        canonicalUrl: 'https://vendas.ticketmaker.com.br/evento/invalid/0-0',
        title: 'Bad',
        locationText: 'Centro - Salvador/BA',
        scheduleLine: 'Sex, 18 Dez',
        contentHash: 'bad',
      },
      {
        externalId: '29563-317',
        canonicalUrl:
          'https://vendas.ticketmaker.com.br/evento/e-a-bahia-vida-baco-oh-kanalha/29563-317',
        title: 'É a Bahia Vida',
        locationText: 'Alto do Andu - Salvador/BA',
        scheduleLine: '19 Dez',
        contentHash: 'good',
      },
    ];

    const result = await collectTicketmakerEventDetails(stubs, { concurrency: 2 });
    expect(result.errors).toBeGreaterThanOrEqual(1);
    expect(result.events.length).toBe(1);
    expect(result.events[0]!.externalId).toBe('29563-317');
  });

  it('usa listagem em link privado sem marcar parse_incomplete', async () => {
    const stubs: TicketmakerListingStub[] = [
      {
        externalId: '29686-1101',
        canonicalUrl: 'https://vendas.ticketmaker.com.br/evento/corrida/privado/29686-1101',
        title: 'Corrida PCD',
        locationText: 'Parque - Salvador/BA',
        scheduleLine: '25 Dez',
        contentHash: 'pcd',
      },
    ];

    const result = await collectTicketmakerEventDetails(stubs, { concurrency: 1 });
    expect(result.errors).toBe(0);
    expect(result.discard.restrictedFromListing).toBe(1);
    expect(result.events).toHaveLength(1);
    expect(result.events[0]!.title).toBe('Corrida PCD');
  });
});