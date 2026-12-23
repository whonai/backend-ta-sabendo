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
});