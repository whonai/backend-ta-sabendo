import { buildReelFrameTimestamps } from '../src/services/instagram/reelFrameSampling';
import { mapApifyRowsToReels } from '../src/instagram/apifyMediaMapping';

describe('buildReelFrameTimestamps', () => {
  it('distribui amostras entre margens do vídeo', () => {
    const stamps = buildReelFrameTimestamps(20, 5);
    expect(stamps).toHaveLength(5);
    expect(stamps[0]).toBeGreaterThanOrEqual(0);
    expect(stamps[stamps.length - 1]).toBeLessThanOrEqual(20);
    expect(stamps[0]).toBeLessThan(stamps[stamps.length - 1]);
  });

  it('usa meio do clipe quando há uma só amostra', () => {
    expect(buildReelFrameTimestamps(10, 1)).toEqual([5]);
  });
});

describe('mapApifyRowsToReels', () => {
  it('mapeia vídeo com shortCode para mediaId reel_*', () => {
    const reels = mapApifyRowsToReels(
      [
        {
          shortCode: 'AbCdEf',
          videoUrl: 'https://cdn.example/v.mp4',
          ownerUsername: 'festa_baiana',
          timestamp: 1_700_000_000,
        },
      ],
      'fallback'
    );
    expect(reels).toHaveLength(1);
    expect(reels[0].mediaId).toBe('reel_AbCdEf');
    expect(reels[0].username).toBe('festa_baiana');
    expect(reels[0].videoUrl).toContain('.mp4');
  });

  it('ignora linhas sem vídeo', () => {
    const reels = mapApifyRowsToReels(
      [{ shortCode: 'x', displayUrl: 'https://cdn.example/img.jpg' }],
      'user'
    );
    expect(reels).toHaveLength(0);
  });
});