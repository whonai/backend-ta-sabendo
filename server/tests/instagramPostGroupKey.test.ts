import { parentPostKey } from '../src/services/instagram/instagramPostGroupKey';

describe('parentPostKey', () => {
  it('agrupa slides do mesmo post', () => {
    expect(parentPostKey('123__slide_0')).toBe('post:123');
    expect(parentPostKey('123__slide_1')).toBe('post:123');
  });

  it('mídia solo fica em chave própria', () => {
    expect(parentPostKey('abc123')).toBe('solo:abc123');
  });
});