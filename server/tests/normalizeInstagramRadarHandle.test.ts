import {
  normalizeInstagramRadarHandle,
  parseInstagramTestHandlesEnv,
} from '../src/services/instagram/normalizeInstagramRadarHandle';

describe('normalizeInstagramRadarHandle', () => {
  it('aceita @ e minúsculas', () => {
    expect(normalizeInstagramRadarHandle('@Meu_Perfil')).toEqual({
      ok: true,
      handle: 'meu_perfil',
    });
  });

  it('extrai handle de URL', () => {
    expect(normalizeInstagramRadarHandle('https://instagram.com/casa.show/')).toEqual({
      ok: true,
      handle: 'casa.show',
    });
  });

  it('rejeita URL de post', () => {
    const r = normalizeInstagramRadarHandle('https://www.instagram.com/p/ABC123/');
    expect(r.ok).toBe(false);
  });

  it('parse env override', () => {
    expect(parseInstagramTestHandlesEnv('@a, b ,  https://instagram.com/c')).toEqual([
      'a',
      'b',
      'c',
    ]);
  });
});