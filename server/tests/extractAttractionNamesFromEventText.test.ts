import { describe, expect, it } from '@jest/globals';
import { extractAttractionNamesFromEventTitleAndDescription } from '../src/utils/extractAttractionNamesFromEventText';

describe('extractAttractionNamesFromEventTitleAndDescription', () => {
  it('lê line-up rotulado na descrição', () => {
    expect(
      extractAttractionNamesFromEventTitleAndDescription('Festival de Verão', 'Line-up: Liniker, Maria Bethânia')
    ).toEqual(['Liniker', 'Maria Bethânia']);
  });

  it('combina título descritivo com bloco Atrações', () => {
    expect(
      extractAttractionNamesFromEventTitleAndDescription(
        'Roda de Samba do Grupo Botequim',
        'Atrações: DJ Roots, Grupo Samba da Bahia'
      )
    ).toEqual(['Grupo Botequim', 'DJ Roots', 'Grupo Samba da Bahia']);
  });

  it('ignora blocos de observações e rótulos genéricos Show/Programação', () => {
    expect(
      extractAttractionNamesFromEventTitleAndDescription('Festival Local', [
        'Observações: Não é permitido entrar com bebidas alcoólicas.',
        'Show: evento beneficente com open food e estacionamento pago.',
        'Programação: 20h abertura, 22h apresentação especial.',
        'Line-up: Banda Azul',
      ].join('\n'))
    ).toEqual(['Banda Azul']);
  });
});