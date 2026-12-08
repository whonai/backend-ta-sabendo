import {
  buildInstagramScraperActorInput,
  instagramRadarLookbackDays,
  instagramRadarReelsLimit,
  onlyPostsNewerThanFromLookbackDays,
} from '../src/instagram/apifyInstagramScraperInput';

describe('instagram radar apify input', () => {
  it('defaults limit 3 and lookback 4 days', () => {
    delete process.env.INSTAGRAM_RADAR_REELS_LIMIT;
    delete process.env.INSTAGRAM_RADAR_LOOKBACK_DAYS;
    expect(instagramRadarReelsLimit()).toBe(3);
    expect(instagramRadarLookbackDays()).toBe(4);
    expect(onlyPostsNewerThanFromLookbackDays(4)).toBe('4 days');
  });

  it('passa onlyPostsNewerThan ao actor', () => {
    const input = buildInstagramScraperActorInput('foo_bar', 'reels', 3, {
      onlyPostsNewerThan: '4 days',
    });
    expect(input.onlyPostsNewerThan).toBe('4 days');
    expect(input.resultsLimit).toBe(3);
  });
});