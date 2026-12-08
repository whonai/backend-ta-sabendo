import { formatEventTitle } from '../src/services/motor-football/formatEventTitle';

describe('formatEventTitle', () => {
  it('formata mandante x visitante preservando siglas', () => {
    expect(formatEventTitle('ec bahia', 'crb')).toBe('EC Bahia x CRB');
    expect(formatEventTitle('FLAMENGO', 'PALMEIRAS')).toBe('Flamengo x Palmeiras');
  });

  it('mantém capitalização mista', () => {
    expect(formatEventTitle('São Paulo FC', 'Red Bull Bragantino')).toBe(
      'São Paulo FC x Red Bull Bragantino'
    );
  });
});