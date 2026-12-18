import {
  canonicalTicketmakerEventUrl,
  parseTicketmakerEventPath,
  stripTicketmakerUtmParams,
} from '../src/services/motor-ticketmaker/ticketmakerUrl';

describe('ticketmakerUrl', () => {
  it('remove utm_* da URL de detalhe', () => {
    const cleaned = stripTicketmakerUtmParams(
      'https://vendas.ticketmaker.com.br/evento/e-a-bahia-vida-baco-oh-kanalha/29563-317?utm_source=home&utm_medium=internal'
    );
    expect(cleaned).toBe(
      'https://vendas.ticketmaker.com.br/evento/e-a-bahia-vida-baco-oh-kanalha/29563-317'
    );
  });

  it('extrai externalId ct-cl', () => {
    const ids = parseTicketmakerEventPath(
      '/evento/e-a-bahia-vida-baco-oh-kanalha/29563-317?utm_campaign=x'
    );
    expect(ids).toEqual({ externalId: '29563-317', ct: '29563', cl: '317' });
  });

  it('monta URL canônica', () => {
    expect(
      canonicalTicketmakerEventUrl(
        'https://vendas.ticketmaker.com.br/evento/baile-da-santinha/29716-188?utm_content=card'
      )
    ).toBe('https://vendas.ticketmaker.com.br/evento/baile-da-santinha/29716-188');
  });
});