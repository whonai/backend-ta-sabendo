import { describe, expect, it } from '@jest/globals';
import {
  extractAttractionNamesFromEventTitleAndDescription,
  extractAttractionNamesFromExplicitAttractionBlock,
} from '../src/utils/extractAttractionNamesFromEventText';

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

  it('lê Bandas: e Shows com:', () => {
    expect(
      extractAttractionNamesFromEventTitleAndDescription(
        'Réveillon na Praia',
        'Shows com: Bell Marques\nBandas: Ilê Aiyê, Banjo Novo'
      )
    ).toEqual(['Bell Marques', 'Ilê Aiyê', 'Banjo Novo']);
  });

  it('bloco explícito sem rótulo (caixa de atrações)', () => {
    expect(extractAttractionNamesFromExplicitAttractionBlock('Saulo\nDJ Roots')).toEqual([
      'Saulo',
      'DJ Roots',
    ]);
  });

  it('descarta lixo em blocos rotulados (ingresso, caps, frase longa)', () => {
    expect(
      extractAttractionNamesFromEventTitleAndDescription('Festa', [
        'Line-up: Bell Marques, OPEN BAR NA PISTA VIP',
        'Atrações: Garanta já seu ingresso no Sympla',
        'Com: Camarote Gold',
        'Bandas: Banda Azul',
      ].join('\n'))
    ).toEqual(['Bell Marques', 'Banda Azul']);
  });

  it('na dúvida retorna vazio — não infere de texto genérico', () => {
    expect(
      extractAttractionNamesFromEventTitleAndDescription(
        'Festival Beneficente no Centro Cultural',
        'Entrada gratuita. Lote 1 à venda no Sympla. Produção: Agência X.'
      )
    ).toEqual([]);
    expect(
      extractAttractionNamesFromExplicitAttractionBlock(
        'Ingressos sujeito a alteração. Realização: Produtora Y.'
      )
    ).toEqual([]);
  });
});