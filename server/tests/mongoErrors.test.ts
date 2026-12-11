import { isMongoDuplicateKeyError } from '../src/auth/mongoErrors';

describe('auth/mongoErrors', () => {
  it('detecta código 11000 numérico ou string', () => {
    expect(isMongoDuplicateKeyError({ code: 11000 })).toBe(true);
    expect(isMongoDuplicateKeyError({ code: '11000' })).toBe(true);
    expect(isMongoDuplicateKeyError({ code: 1 })).toBe(false);
    expect(isMongoDuplicateKeyError(null)).toBe(false);
  });
});