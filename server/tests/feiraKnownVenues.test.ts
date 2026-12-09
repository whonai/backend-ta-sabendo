import { applyFeiraKnownVenueHints } from '../src/services/geo/feiraKnownVenues';

describe('feiraKnownVenues', () => {
  it('corrige Galdino Leite + bairro Subaé', () => {
    const out = applyFeiraKnownVenueHints({
      venueName: 'Estádio Municipal Galdino Leite Filho',
      neighborhood: 'Centro',
      citySlug: 'feira-de-santana-ba',
    });
    expect(out.neighborhood).toBe('Subaé');
    expect(out.venueName).toContain('Galdino Leite');
  });
});