import { parseTicketmakerArtistsGeminiJson } from '../src/services/motor-ticketmaker/ticketmakerGeminiArtistsExtraction';

describe('parseTicketmakerArtistsGeminiJson', () => {
  it('aceita JSON estrito com artists', () => {
    const artists = parseTicketmakerArtistsGeminiJson(
      '{"artists":["DJ Malu Salvador","Banda Raízes do Pelô"]}'
    );
    expect(artists).toEqual(['DJ Malu Salvador', 'Banda Raízes do Pelô']);
  });

  it('descarta frases e metadados', () => {
    const artists = parseTicketmakerArtistsGeminiJson(
      '{"artists":["Ingressos a partir de R$ 35","Banda Raízes do Pelô"]}'
    );
    expect(artists).toEqual(['Banda Raízes do Pelô']);
  });

  it('rejeita payload sem array artists', () => {
    expect(() => parseTicketmakerArtistsGeminiJson('{"lineup":["X"]}')).toThrow();
  });
});