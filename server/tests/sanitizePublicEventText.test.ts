import { sanitizeEventTitle, stripEmojis } from '../src/utils/sanitizePublicEventText';

describe('sanitizePublicEventText', () => {
  it('remove emojis do título', () => {
    const raw = '🔥🎭✨🎶 Show no Pelourinho';
    expect(stripEmojis(raw)).toBe('Show no Pelourinho');
    expect(sanitizeEventTitle(raw)).toBe('Show no Pelourinho');
  });

  it('remove hashtags', () => {
    expect(sanitizeEventTitle('Festa #pelourinho #bahia')).toBe('Festa');
  });
});