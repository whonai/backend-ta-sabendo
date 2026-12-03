import { signOAuthState, verifyOAuthState } from '../src/auth/oauthState';

describe('auth/oauthState', () => {
  it('state assinado verifica imediatamente', () => {
    const state = signOAuthState();
    expect(verifyOAuthState(state)).toBe(true);
  });

  it('rejeita state adulterado', () => {
    const state = signOAuthState();
    expect(verifyOAuthState(`${state}tampered`)).toBe(false);
    expect(verifyOAuthState('a.b')).toBe(false);
  });
});