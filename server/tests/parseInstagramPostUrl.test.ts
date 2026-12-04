import { parseInstagramPostUrl } from '../src/services/instagram/parseInstagramPostUrl';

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