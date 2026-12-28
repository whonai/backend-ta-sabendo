import { describe, expect, it } from '@jest/globals';
import {
  eventContentKey,
  normalizeKeyText,
  sameEventContentKey,
} from '../src/services/events/eventContentKey';

const BASE = {
  title: 'São João do Tomba',
  date: '2027-06-23',
  startTime: '20:00',
  venueName: 'Praça do Tomba',
  municipalityName: 'Feira de Santana',
  municipalityUf: 'BA',
};

function same(a: Record<string, unknown>, b: Record<string, unknown>): boolean {
  return sameEventContentKey(eventContentKey(a), eventContentKey(b));
}

describe('eventContentKey', () => {
  it('ignora maiúsculas, acentos, pontuação e espaços repetidos', () => {
    expect(normalizeKeyText('  São  João: do TOMBA! ')).toBe('sao joao do tomba');
    expect(
      same(BASE, { ...BASE, title: 'SAO JOAO, DO  TOMBA', venueName: 'praca do tomba.', startTime: '20:00' })
    ).toBe(true);
  });

  it('não descarta palavras como "show" ou "festa"', () => {
    expect(same(BASE, { ...BASE, title: 'Festa São João do Tomba' })).toBe(false);
  });

  it('separa por data, horário e local', () => {
    expect(same(BASE, { ...BASE, date: '2027-06-24' })).toBe(false);
    expect(same(BASE, { ...BASE, startTime: '22:00' })).toBe(false);
    expect(same(BASE, { ...BASE, venueName: 'Parque de Exposições' })).toBe(false);
  });

  it('separa por município quando os dois lados têm', () => {
    expect(
      same(BASE, { ...BASE, municipalityName: 'Salvador', citySlug: 'salvador-ba' })
    ).toBe(false);
    expect(same(BASE, { ...BASE, citySlug: 'feira-de-santana-ba' })).toBe(true);
    expect(same(BASE, { ...BASE, municipalityName: '', municipalityUf: '' })).toBe(true);
  });

  it('usa venueId quando não há nome do local', () => {
    const byId = { ...BASE, venueName: 'Local a confirmar', venueId: 'venue_1' };
    expect(same(byId, { ...byId, venueName: undefined })).toBe(true);
    expect(same(byId, { ...byId, venueId: 'venue_2' })).toBe(false);
    expect(same({ ...BASE, venueName: '' }, { ...BASE, venueName: '' })).toBe(false);
  });

  it('não casa evento sem título, data ou horário', () => {
    expect(same({ ...BASE, title: '!!!' }, { ...BASE, title: '???' })).toBe(false);
    expect(same({ ...BASE, startTime: '' }, { ...BASE, startTime: '' })).toBe(false);
    expect(same({ ...BASE, date: '' }, { ...BASE, date: '' })).toBe(false);
  });
});
