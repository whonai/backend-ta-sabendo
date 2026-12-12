import {
  isInstagramRadarCronOverrideUrlsMode,
  resolveInstagramRadarCronCollectMode,
  resolveInstagramRadarProfileCollectGate,
} from '../src/services/instagram/instagramUrlQueueInput';

describe('Instagram Radar cron collect mode', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv };
    delete process.env.INSTAGRAM_RADAR_OVERRIDE_URLS;
    delete process.env.INSTAGRAM_TEST_HANDLES;
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  it('modo full sem override URLs', () => {
    expect(resolveInstagramRadarCronCollectMode(process.env)).toBe('full');
    expect(isInstagramRadarCronOverrideUrlsMode(process.env)).toBe(false);
  });

  it('modo override_urls_only quando há URLs no env', () => {
    process.env.INSTAGRAM_RADAR_OVERRIDE_URLS =
      'https://www.instagram.com/p/ABC/\nhttps://www.instagram.com/reel/XYZ/';
    expect(resolveInstagramRadarCronCollectMode(process.env)).toBe('override_urls_only');
    expect(isInstagramRadarCronOverrideUrlsMode(process.env)).toBe(true);
  });

  it('gate de perfis: URLs exclusivas ignoram INSTAGRAM_TEST_HANDLES', () => {
    process.env.INSTAGRAM_RADAR_OVERRIDE_URLS = 'https://www.instagram.com/p/ONLY/';
    process.env.INSTAGRAM_TEST_HANDLES = 'perfil_a,perfil_b';

    expect(resolveInstagramRadarProfileCollectGate(process.env)).toEqual({
      skipProfiles: true,
      envHandles: [],
      fromEnvOverride: false,
    });
  });

  it('gate de perfis: sem URLs usa INSTAGRAM_TEST_HANDLES', () => {
    process.env.INSTAGRAM_TEST_HANDLES = '@foo, bar';

    expect(resolveInstagramRadarProfileCollectGate(process.env)).toEqual({
      skipProfiles: false,
      envHandles: ['foo', 'bar'],
      fromEnvOverride: true,
    });
  });
});