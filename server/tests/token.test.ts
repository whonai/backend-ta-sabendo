import { hashPassword, signToken, verifyPassword, verifyToken } from '../src/auth/token';

describe('auth/token', () => {
  it('signToken e verifyToken round-trip', () => {
    const token = signToken('user_abc');
    expect(verifyToken(token)).toBe('user_abc');
  });

  it('verifyToken rejeita token adulterado', () => {
    const token = signToken('user_abc');
    expect(verifyToken(`${token}x`)).toBeNull();
    expect(verifyToken('bad.token')).toBeNull();
  });

  it('hashPassword e verifyPassword', () => {
    const stored = hashPassword('senha-segura');
    expect(verifyPassword('senha-segura', stored)).toBe(true);
    expect(verifyPassword('outra', stored)).toBe(false);
  });
});