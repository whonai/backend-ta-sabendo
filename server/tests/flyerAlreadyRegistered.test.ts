import {
  FlyerAlreadyRegisteredError,
  previewFromExistingFlyer,
  summarizeFlyerBatchResults,
} from '../src/utils/flyerAlreadyRegistered';

describe('flyerAlreadyRegistered', () => {
  it('mantém a mensagem de conteúdo já publicado no mapa', () => {
    const err = new FlyerAlreadyRegisteredError('published', 'flyer_ia-abc');
    expect(err.code).toBe('duplicate_event_publish');
    expect(err.message).toBe(
      'Mesmo conteúdo já cadastrado (já publicado no mapa). Revise na fila de curadoria — id flyer_ia-abc.'
    );
    expect(err.existingStatus).toBe('published');
  });

  it('marca publicado como já cadastrado e pending como fila', () => {
    expect(previewFromExistingFlyer(0, null)).toEqual({
      index: 0,
      alreadyRegistered: false,
      inReviewQueue: false,
    });
    expect(
      previewFromExistingFlyer(1, { existingEventId: 'evt-1', existingStatus: 'published' })
        .alreadyRegistered
    ).toBe(true);
    expect(
      previewFromExistingFlyer(2, { existingEventId: 'evt-2', existingStatus: 'pending' })
    ).toMatchObject({ alreadyRegistered: false, inReviewQueue: true, existingEventId: 'evt-2' });
  });

  it('resume o lote sem tratar duplicado como falha', () => {
    const summary = summarizeFlyerBatchResults([
      { index: 0, outcome: 'already_registered' },
      { index: 1, outcome: 'saved' },
      { index: 2, outcome: 'saved' },
      { index: 3, outcome: 'failed', message: 'Título obrigatório' },
    ]);
    expect(summary).toEqual({ saved: 2, alreadyRegistered: 1, failed: 1 });
  });
});
