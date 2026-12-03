import { normalizeEmail, validateName, validatePassword } from '../src/auth/validation';

describe('auth/validation', () => {
  it('normalizeEmail aceita e-mails válidos em minúsculas', () => {
    expect(normalizeEmail('  Foo@Bar.com  ')).toBe('foo@bar.com');
  });

  it('normalizeEmail rejeita inválidos', () => {
    expect(normalizeEmail('')).toBeNull();
    expect(normalizeEmail('sem-arroba')).toBeNull();
    expect(normalizeEmail(null)).toBeNull();
  });

  it('validatePassword exige 6+ caracteres', () => {
    expect(validatePassword('12345')).toBeNull();
    expect(validatePassword('123456')).toBe('123456');
  });

  it('validateName usa fallback do e-mail', () => {
    expect(validateName('', 'naiara@gmail.com')).toBe('naiara');
    expect(validateName('  Naiara  ', 'x@y.com')).toBe('Naiara');
  });
});