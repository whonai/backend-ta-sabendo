import { groupApifyPostSlidesForVision } from '../src/services/instagram/groupApifyPostSlides';

describe('groupApifyPostSlidesForVision', () => {
  it('agrupa slides com mesmo apifyParentPostId', () => {
    const entries = [
      {
        venueId: 'v1',
        item: {
          mediaId: 'post1__slide_1',
          apifyParentPostId: 'post1',
          username: 'a',
          mediaType: 'image' as const,
          mediaUrl: 'u1',
          timestamp: '',
        },
      },
      {
        venueId: 'v1',
        item: {
          mediaId: 'post1__slide_0',
          apifyParentPostId: 'post1',
          username: 'a',
          mediaType: 'image' as const,
          mediaUrl: 'u2',
          timestamp: '',
        },
      },
      {
        venueId: 'v1',
        item: {
          mediaId: 'solo2',
          username: 'a',
          mediaType: 'image' as const,
          mediaUrl: 'u3',
          timestamp: '',
        },
      },
    ];

    const groups = groupApifyPostSlidesForVision(entries);
    expect(groups).toHaveLength(2);
    const carousel = groups.find((g) => g.length === 2);
    expect(carousel?.map((e) => e.item.mediaId)).toEqual(['post1__slide_0', 'post1__slide_1']);
  });
});