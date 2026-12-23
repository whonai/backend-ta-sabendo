import { collectIgnoreCacheFromEnv } from '../src/utils/collectIgnoreCache';

describe('collectIgnoreCacheFromEnv', () => {
  it('aceita true/1 na primeira chave presente', () => {
    expect(collectIgnoreCacheFromEnv({ TICKETMAKER_IGNORE_CACHE: 'true' }, ['TICKETMAKER_IGNORE_CACHE'])).toBe(
      true
    );
    expect(collectIgnoreCacheFromEnv({ INGRESSE_IGNORE_CACHE: '1' }, ['INGRESSE_IGNORE_CACHE'])).toBe(true);
  });

  it('retorna false quando ausente ou outro valor', () => {
    expect(collectIgnoreCacheFromEnv({}, ['SHOTGUN_IGNORE_CACHE'])).toBe(false);
    expect(collectIgnoreCacheFromEnv({ SHOTGUN_IGNORE_CACHE: 'false' }, ['SHOTGUN_IGNORE_CACHE'])).toBe(
      false
    );
  });
});