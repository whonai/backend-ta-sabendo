import { isNewlyPublished } from '../src/utils/publishTransition';

describe('isNewlyPublished', () => {
  it('notifica na primeira publicação', () => {
    expect(isNewlyPublished('pending', 'published')).toBe(true);
    expect(isNewlyPublished('unconfirmed', 'published')).toBe(true);
    expect(isNewlyPublished(undefined, 'published')).toBe(true);
  });

  it('não renotifica se já estava published', () => {
    expect(isNewlyPublished('published', 'published')).toBe(false);
  });

  it('ignora outros status', () => {
    expect(isNewlyPublished('pending', 'confirmed')).toBe(false);
  });
});