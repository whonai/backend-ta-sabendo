import { flyerPrimaryExtractionText } from '../src/services/events/instagramEventsCollectionDoc';

describe('flyerPrimaryExtractionText', () => {
  it('usa OCR quando há conteúdo suficiente', () => {
    const ocr = 'É a Bahia Vida! Baco Exu do Blues — 19/12 21h Alto do Andu';
    const caption = '🎵 Ouça agora no Spotify @casadeshows';
    expect(flyerPrimaryExtractionText(ocr, caption)).toBe(ocr);
  });

  it('cai na legenda só sem OCR', () => {
    expect(flyerPrimaryExtractionText('', 'texto da legenda')).toBe('texto da legenda');
  });
});