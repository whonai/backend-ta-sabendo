import { classifySescEventCategory } from '../src/services/motor-sesc/sescCategory';
import { detectSescIsFree } from '../src/services/motor-sesc/sescIsFree';
import { formatEventTitle } from '../src/services/motor-sesc/formatEventTitle';
import { lookupSescVenue } from '../src/services/motor-sesc/sescVenues';
import { parseBrazilianSlashDate } from '../src/services/motor-sesc/sescDateParse';

describe('motor-sesc helpers', () => {
  it('formatEventTitle normaliza caixa alta', () => {
    expect(formatEventTitle('SHOW DE ROCK')).toBe('Show de Rock');
  });

  it('detectSescIsFree reconhece gratuidade', () => {
    expect(detectSescIsFree('Entrada franca')).toBe(true);
    expect(detectSescIsFree('R$ 25')).toBe(false);
  });

  it('classifySescEventCategory mapeia cultura e shows', () => {
    expect(classifySescEventCategory(['Cultura', 'Teatro'], 'Espetáculo de dança')).toContain(
      'Arte'
    );
    expect(classifySescEventCategory(['Música'], 'Show ao vivo')).toContain('Shows');
  });

  it('lookupSescVenue encontra Pelourinho', () => {
    const row = lookupSescVenue('Teatro Sesc-Senac Pelourinho');
    expect(row?.citySlug).toBe('salvador-ba');
  });

  it('parseBrazilianSlashDate', () => {
    const dt = parseBrazilianSlashDate('19/12/2026');
    expect(dt).not.toBeNull();
    expect(dt!.getFullYear()).toBe(2026);
  });
});