import { filterStoriesToLatestPostOnly } from '../src/services/instagram/filterStoriesToLatestPost';

describe('filterStoriesToLatestPostOnly', () => {
  it('mantém só o post mais recente (carrossel inteiro)', () => {
    const items = [
      {
        mediaId: 'old__slide_0',
        username: 'fonte',
        apifyParentPostId: 'old',
        mediaType: 'image' as const,
        mediaUrl: 'https://example.com/old.jpg',
        timestamp: '2020-01-01T12:00:00.000Z',
      },
      {
        mediaId: 'new__slide_0',
        username: 'fonte',
        apifyParentPostId: 'new',
        mediaType: 'image' as const,
        mediaUrl: 'https://example.com/n0.jpg',
        timestamp: '2026-03-01T12:00:00.000Z',
      },
      {
        mediaId: 'new__slide_1',
        username: 'fonte',
        apifyParentPostId: 'new',
        mediaType: 'image' as const,
        mediaUrl: 'https://example.com/n1.jpg',
        timestamp: '2026-03-01T12:00:00.000Z',
      },
    ];
    const out = filterStoriesToLatestPostOnly(items);
    expect(out.map((i) => i.mediaId).sort()).toEqual(['new__slide_0', 'new__slide_1']);
  });
});