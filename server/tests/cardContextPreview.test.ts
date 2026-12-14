import { buildCardContextPreview } from '../src/services/events/cardContextPreview';

describe('buildCardContextPreview', () => {
  it('retorna trecho sanitizado distinto do título', () => {
    const preview = buildCardContextPreview(
      'Roda atrás do Mercado. Traga sua cuia.\n\nLink na bio',
      'Samba no Largo'
    );
    expect(preview).toBeTruthy();
    expect(preview).not.toMatch(/link na bio/i);
    expect(preview!.length).toBeLessThanOrEqual(120);
  });

  it('não repete o título como contexto', () => {
    expect(buildCardContextPreview('Samba no Largo', 'Samba no Largo')).toBeUndefined();
  });
});