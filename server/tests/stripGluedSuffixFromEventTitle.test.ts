import { stripGluedSuffixFromEventTitle } from '../src/utils/stripGluedSuffixFromEventTitle';
import {
  formatBrazilianCityWithUf,
  sanitizeEventAddress,
  sanitizeEventTitle,
} from '../src/utils/sanitizePublicEventText';

describe('stripGluedSuffixFromEventTitle', () => {
  it('remove data colada e bairro repetido (Shotgun)', () => {
    const raw =
      'BOM FIM DE FESTA & SAMBA DE QUINTABOM FIM18 de dezembro de 2025';
    expect(stripGluedSuffixFromEventTitle(raw)).toBe(
      'BOM FIM DE FESTA & SAMBA DE QUINTA',
    );
    expect(sanitizeEventTitle(raw)).toBe('Bom Fim de Festa & Samba de Quinta');
  });

  it('remove sufixo com mês abreviado', () => {
    const raw = 'Festa BREU Pelourinho21 dez 2025';
    expect(stripGluedSuffixFromEventTitle(raw)).toBe('Festa BREU Pelourinho');
  });
});

describe('formatBrazilianCityWithUf', () => {
  it('title case na cidade com UF', () => {
    expect(formatBrazilianCityWithUf('salvador - BA')).toBe('Salvador - BA');
    expect(sanitizeEventAddress('Bar X, salvador - BA')).toBe('Bar X, Salvador - BA');
  });
});