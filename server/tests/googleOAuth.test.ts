import {
  getGoogleLoginStartUrl,
  getGoogleRedirectUri,
  isGoogleOAuthConfigured,
} from '../src/auth/googleOAuth';

describe('auth/googleOAuth', () => {
  const env = process.env;

  beforeEach(() => {
    jest.resetModules();
    process.env = { ...env };
    delete process.env.GOOGLE_CLIENT_ID;
    delete process.env.GOOGLE_CLIENT_SECRET;
    delete process.env.GOOGLE_REDIRECT_URI;
    delete process.env.RENDER_EXTERNAL_URL;
    delete process.env.PORT;
  });

  afterAll(() => {
    process.env = env;
  });

  it('isGoogleOAuthConfigured false sem credenciais', () => {
    expect(isGoogleOAuthConfigured()).toBe(false);
  });

  it('isGoogleOAuthConfigured true com id e secret', () => {
    process.env.GOOGLE_CLIENT_ID = 'id';
    process.env.GOOGLE_CLIENT_SECRET = 'secret';
    jest.isolateModules(() => {
      const { isGoogleOAuthConfigured: configured } = require('../src/auth/googleOAuth');
      expect(configured()).toBe(true);
    });
  });

  it('getGoogleRedirectUri usa GOOGLE_REDIRECT_URI quando definido', () => {
    process.env.GOOGLE_REDIRECT_URI = 'https://api.example.com/api/auth/google/callback';
    jest.isolateModules(() => {
      const { getGoogleRedirectUri: uri } = require('../src/auth/googleOAuth');
      expect(uri()).toBe('https://api.example.com/api/auth/google/callback');
    });
  });

  it('getGoogleRedirectUri usa RENDER_EXTERNAL_URL em produção implícita', () => {
    process.env.RENDER_EXTERNAL_URL = 'https://ta-rolando-api.onrender.com';
    jest.isolateModules(() => {
      const { getGoogleRedirectUri: uri } = require('../src/auth/googleOAuth');
      expect(uri()).toBe('https://ta-rolando-api.onrender.com/api/auth/google/callback');
    });
  });

  it('getGoogleLoginStartUrl monta /auth/google na base da API', () => {
    expect(getGoogleLoginStartUrl('https://host.com/api')).toBe(
      'https://host.com/api/auth/google'
    );
  });
});