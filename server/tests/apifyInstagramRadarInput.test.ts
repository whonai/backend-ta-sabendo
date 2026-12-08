import {
  buildInstagramScraperActorInput,
  instagramRadarLookbackDays,
  instagramRadarPostsLimit,
  instagramRadarReelsLimit,
  onlyPostsNewerThanFromLookbackDays,
} from '../src/instagram/apifyInstagramScraperInput';

describe('instagram radar apify input', () => {
  it('defaults limit 3 and lookback 4 days', () => {
    delete process.env.INSTAGRAM_RADAR_REELS_LIMIT;
    delete process.env.INSTAGRAM_RADAR_POSTS_LIMIT;
    delete process.env.INSTAGRAM_RADAR_LOOKBACK_DAYS;
    expect(instagramRadarReelsLimit()).toBe(3);
    expect(instagramRadarPostsLimit()).toBe(5);
    expect(instagramRadarLookbackDays()).toBe(4);
    expect(onlyPostsNewerThanFromLookbackDays(4)).toBe('4 days');
  });

  it('passa onlyPostsNewerThan ao actor (reels e posts)', () => {
    const reelsInput = buildInstagramScraperActorInput('foo_bar', 'reels', 3, {
      onlyPostsNewerThan: '4 days',
    });
    expect(reelsInput.onlyPostsNewerThan).toBe('4 days');
    expect(reelsInput.resultsLimit).toBe(3);

    const postsInput = buildInstagramScraperActorInput('foo_bar', 'posts', 5, {
      onlyPostsNewerThan: '5 days',
    });
    expect(postsInput.onlyPostsNewerThan).toBe('5 days');
    expect(postsInput.resultsLimit).toBe(5);
  });
});