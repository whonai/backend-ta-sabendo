import { reelStoryNeedsGeminiReprocess } from '../src/services/instagram/reelStoryReprocessPolicy';

describe('reelStoryNeedsGeminiReprocess', () => {
  it('não reprocessa quando já há evento vinculado', () => {
    expect(
      reelStoryNeedsGeminiReprocess({
        processingStatus: 'PROCESSED',
        linkedEventId: 'ev-1',
        ocrText: 'agenda',
      })
    ).toBe(false);
  });

  it('reprocessa ERROR e NEW', () => {
    expect(reelStoryNeedsGeminiReprocess({ processingStatus: 'ERROR' })).toBe(true);
    expect(reelStoryNeedsGeminiReprocess({ processingStatus: 'NEW' })).toBe(true);
  });

  it('reprocessa IGNORED sem linkedEventId', () => {
    expect(
      reelStoryNeedsGeminiReprocess({ processingStatus: 'IGNORED', extractionConfidence: 0.2 })
    ).toBe(true);
  });

  it('reprocessa quando não há OCR salvo', () => {
    expect(reelStoryNeedsGeminiReprocess({ processingStatus: 'PROCESSED', ocrText: '' })).toBe(
      true
    );
  });

  it('reprocessa PROCESSED com OCR mas sem evento vinculado', () => {
    expect(
      reelStoryNeedsGeminiReprocess({
        processingStatus: 'PROCESSED',
        ocrText: 'agenda completa',
      })
    ).toBe(true);
  });

  it('force reprocessa mesmo com OCR salvo', () => {
    expect(
      reelStoryNeedsGeminiReprocess(
        { processingStatus: 'PROCESSED', ocrText: 'ok' },
        { force: true }
      )
    ).toBe(true);
  });

  it('force reprocessa mesmo com linkedEventId', () => {
    expect(
      reelStoryNeedsGeminiReprocess(
        { processingStatus: 'PROCESSED', linkedEventId: 'ev-1', ocrText: 'ok' },
        { force: true }
      )
    ).toBe(true);
  });
});