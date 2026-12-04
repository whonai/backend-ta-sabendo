import {
  isInstagramReelUrl,
  parseInstagramPostUrl,
} from '../src/services/instagram/parseInstagramPostUrl';

describe('parseInstagramPostUrl', () => {
  it('aceita /p/', () => {
    const p = parseInstagramPostUrl('https://www.instagram.com/p/CGgDsi7JQdS/?igsh=foo');
    expect(p?.shortcode).toBe('CGgDsi7JQdS');
    expect(p?.canonicalUrl).toContain('/p/CGgDsi7JQdS/');
  });

  it('aceita /reel/ e hint de usuário', () => {
    const p = parseInstagramPostUrl('https://instagram.com/salvadornaobrinca/reel/Ab12Cd34/');
    expect(p?.shortcode).toBe('Ab12Cd34');
    expect(p?.usernameHint).toBe('salvadornaobrinca');
  });
});

describe('isInstagramReelUrl', () => {
  it('detecta reel', () => {
    expect(isInstagramReelUrl('https://www.instagram.com/reel/ABC/')).toBe(true);
    expect(isInstagramReelUrl('https://www.instagram.com/p/ABC/')).toBe(false);
  });
});