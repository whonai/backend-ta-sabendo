import { parsePeNewsEventSchedule } from '../src/services/motor-sesc/adapters/sescPeAdapter';
import { classifySescEventCategory } from '../src/services/motor-sesc/sescCategory';
import { detectSescIsFree } from '../src/services/motor-sesc/sescIsFree';
import { formatEventTitle } from '../src/services/motor-sesc/formatEventTitle';
import { lookupSescVenue } from '../src/services/motor-sesc/sescVenues';
import { parseBrazilianSlashDate } from '../src/services/motor-sesc/sescDateParse';
import {
  isSescEventInCollectRange,
  sescCollectWindow,
} from '../src/services/motor-sesc/sescIngestWindow';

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

  it('parsePeNewsEventSchedule lê (dd/mm) e horário', () => {
    const pub = new Date('2026-11-25T12:00:00.000Z');
    const parsed = parsePeNewsEventSchedule(
      'Hoje (25/11), show a partir das 20h no Sesc Santa Rita',
      pub
    );
    expect(parsed).not.toBeNull();
    expect(parsed!.date.getMonth()).toBe(10);
    expect(parsed!.date.getDate()).toBe(25);
    expect(parsed!.timeTbd).toBe(false);
  });

  it('isSescEventInCollectRange exige data >= hoje em Bahia', () => {
    const window = sescCollectWindow();
    const yesterday = new Date(`${window.fromYmd}T12:00:00-03:00`);
    yesterday.setDate(yesterday.getDate() - 1);
    expect(isSescEventInCollectRange(yesterday, window)).toBe(false);

    const todayNoon = new Date(`${window.fromYmd}T12:00:00-03:00`);
    expect(isSescEventInCollectRange(todayNoon, window)).toBe(true);
  });
});