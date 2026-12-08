import {
  lookupBrazilianStadium,
  resolveFixtureLocation,
} from '../src/services/motor-football/stadiums';

describe('apiFootball stadiums', () => {
  it('resolve Arena Fonte Nova e Barradão em Salvador', () => {
    const fonte = lookupBrazilianStadium('Itaipava Arena Fonte Nova');
    expect(fonte?.citySlug).toBe('salvador-ba');
    expect(fonte?.coordinates).toEqual([-38.5044, -12.9789]);

    const barradao = lookupBrazilianStadium('Barradão');
    expect(barradao?.citySlug).toBe('salvador-ba');
  });

  it('resolve estádios do Campeonato Baiano (FBF)', () => {
    const galdino = lookupBrazilianStadium('Galdino Leite (Vila Canária)');
    expect(galdino?.citySlug).toBe('feira-de-santana-ba');

    const leao = lookupBrazilianStadium('Academia do Leão');
    expect(leao?.citySlug).toBe('salvador-ba');

    const itapetinga = lookupBrazilianStadium('Itapetinga');
    expect(itapetinga?.citySlug).toBe('itapetinga-ba');
  });

  it('resolve Joia da Princesa e Arena Cajueiro em Feira', () => {
    const joia = lookupBrazilianStadium('Estádio Joia da Princesa');
    expect(joia?.citySlug).toBe('feira-de-santana-ba');

    const cajueiro = lookupBrazilianStadium('Arena Cajueiro');
    expect(cajueiro?.citySlug).toBe('feira-de-santana-ba');
  });

  it('não força cidade sem UF para a Bahia', () => {
    const resolved = resolveFixtureLocation({
      stadiumName: 'Estádio Municipal Desconhecido',
      venueCity: 'São Paulo',
    });
    expect(resolved.kind).toBe('pending');
    if (resolved.kind === 'pending') {
      expect(resolved.citySlug).toBe('sao-paulo-sp');
    }
  });

  it('marca pending_location quando cidade é conhecida mas estádio não', () => {
    const resolved = resolveFixtureLocation({
      stadiumName: 'Estádio Municipal Desconhecido',
      venueCity: 'Feira de Santana',
    });
    expect(resolved.kind).toBe('pending');
    if (resolved.kind === 'pending') {
      expect(resolved.citySlug).toBe('feira-de-santana-ba');
    }
  });
});