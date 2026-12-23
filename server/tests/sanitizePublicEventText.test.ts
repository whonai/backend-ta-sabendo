import {
  formatEventDisplayCopy,
  sanitizeEventAddress,
  sanitizeEventTitle,
  sanitizeEventVenueName,
  stripEmojis,
} from '../src/utils/sanitizePublicEventText';

describe('sanitizePublicEventText', () => {
  it('remove emojis do título', () => {
    const raw = '🔥🎭✨🎶 Show no Pelourinho';
    expect(stripEmojis(raw)).toBe('Show no Pelourinho');
    expect(sanitizeEventTitle(raw)).toBe('Show no Pelourinho');
  });

  it('remove hashtags', () => {
    expect(sanitizeEventTitle('Festa #pelourinho #bahia')).toBe('Festa');
  });

  it('normaliza sufixo em CAIXA ALTA em título misto', () => {
    const mixed =
      'Immerse Kids: O mundo das Quatro Estações – SESSÕES: 15H30 E 18H';
    expect(sanitizeEventTitle(mixed)).toBe(
      'Immerse Kids: O mundo das Quatro Estações – Sessões: 15h30 e 18h',
    );
  });

  it('normaliza exemplo de panfleto em CAIXA ALTA', () => {
    const { title, description } = formatEventDisplayCopy({
      title: 'SEXTA DO SAMBA COM GRUPO REVELAÇÃO E DJ FELIPE - 18/12 ÀS 22H',
      description:
        'SEXTA-FEIRA DIA 18/12 A PARTIR DAS 22H NO BAR DO ZÉ!! VAI ROLAR MUITO SAMBA E PAGODE COM GRUPO REVELAÇÃO + DJ FELIPE TOCANDO TUDO. INGRESSOS NO LINK DA BIO 🔥🔥🔥 NÃO FIQUE DE FORA!',
    });

    expect(title).toBe('Sexta do Samba com Grupo Revelação e DJ Felipe');
    expect(description.toLowerCase()).toContain('samba');
    expect(description.toLowerCase()).toContain('pagode');
    expect(description.toLowerCase()).not.toContain('link da bio');
    expect(description).not.toMatch(/18\/12/);
  });

  it('normaliza nome de local com blocos em CAIXA ALTA e separadores +', () => {
    const raw = 'MUSEU DO MAR + PARQUE DAS RUÍNAS + TEATRO DO SESC AV.';
    expect(sanitizeEventVenueName(raw)).toBe(
      'Museu do Mar + Parque das Ruínas + Teatro do SESC Av.',
    );
  });

  it('remove metadados colados com pipe no título (Shotgun)', () => {
    const raw = 'Festa BREU | sábado 21 dez | Techno | R$ 40 | Clube XYZ';
    expect(sanitizeEventTitle(raw)).toBe('Festa BREU');
  });

  it('normaliza endereço com bairro em CAPS e preserva UF e CEP', () => {
    const raw = 'Avenida Presidente Getúlio Vargas CENTRO, Parnaíba, PI, 64200–035';
    expect(sanitizeEventAddress(raw)).toBe(
      'Avenida Presidente Getúlio Vargas Centro, Parnaíba, PI, 64200–035',
    );
  });
});