import { createEventExtractorService } from '../src/services/eventExtractor/EventExtractorService';
import {
  flyerPrimaryExtractionText,
  OCR_REVIEW_CAPTION_MARKER,
} from '../src/services/events/instagramEventsCollectionDoc';

describe('flyerPrimaryExtractionText', () => {
  it('mantém o OCR e anexa a legenda quando ela traz texto novo', () => {
    const ocr = 'É a Bahia Vida! Baco Exu do Blues — 19/12 21h Alto do Andu';
    const caption = 'Rua da Alegria, 100 — entrada R$ 40';
    expect(flyerPrimaryExtractionText(ocr, caption)).toBe(
      `${ocr}\n\n${OCR_REVIEW_CAPTION_MARKER}\n\n${caption}`
    );
  });

  it('não duplica a legenda quando ela já está no OCR', () => {
    const ocr = 'Show de samba 19/12 21h Bar do Andu';
    expect(flyerPrimaryExtractionText(ocr, 'Bar do Andu')).toBe(ocr);
  });

  it('cai na legenda só sem OCR', () => {
    expect(flyerPrimaryExtractionText('', 'texto da legenda')).toBe('texto da legenda');
  });
});

describe('extractFromText caption complement', () => {
  const extractor = createEventExtractorService();
  const reference = new Date('2026-12-16T15:00:00-03:00');

  it('completa endereço, preço e data ambígua a partir da legenda', () => {
    const flyer = 'Show de samba\n19/12 21h\nLocal: Bar do Andu';
    const caption = '19/12/2026\nRua das Flores, 10\nEntrada R$ 40';
    const result = extractor.extractFromText(flyer, 'venue_ig_flyer_x', null, reference, {
      captionText: caption,
    });
    expect(result.isEvent).toBe(true);
    if (!result.isEvent) return;
    expect(result.event.date).toBe('2026-12-19');
    expect(result.event.startTime).toBe('21:00');
    expect(result.event.venue).toMatch(/Bar do Andu/i);
    expect(result.event.price).toBe(40);
    expect(result.event.address).toMatch(/Rua das Flores/i);
  });
});