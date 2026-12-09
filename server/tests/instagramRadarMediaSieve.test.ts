import { describe, expect, it } from '@jest/globals';
import {
  dedupeRadarMediaBatch,
  filterRadarMediaByReservedKeys,
  instagramMediaDedupeKey,
} from '../src/services/instagram/instagramRadarMediaSieve';

describe('instagramRadarMediaSieve', () => {
  it('deduplica pelo mesmo shortcode entre permalink e mediaId', () => {
    const keyA = instagramMediaDedupeKey({
      mediaId: 'reel_ABC',
      permalink: 'https://www.instagram.com/reel/abc/',
    });
    const keyB = instagramMediaDedupeKey({
      mediaId: 'post_parent__1',
      permalink: 'https://www.instagram.com/p/ABC/',
    });
    expect(keyA).toBe('sc:abc');
    expect(keyB).toBe('sc:abc');
  });

  it('não colapsa slides do carrossel pelo mesmo shortcode', () => {
    const { items, skippedInBatch } = dedupeRadarMediaBatch([
      {
        mediaId: 'CAR__slide_0_a',
        permalink: 'https://www.instagram.com/p/CAR/',
      },
      {
        mediaId: 'CAR__slide_1_b',
        permalink: 'https://www.instagram.com/p/CAR/',
      },
    ]);
    expect(skippedInBatch).toBe(0);
    expect(items).toHaveLength(2);
  });

  it('remove duplicatas no lote', () => {
    const { items, skippedInBatch } = dedupeRadarMediaBatch([
      { mediaId: 'reel_X1', permalink: 'https://www.instagram.com/reel/X1/' },
      { mediaId: 'reel_X1_dup', permalink: 'https://www.instagram.com/reel/X1/?utm=1' },
      { mediaId: 'post_y', permalink: 'https://www.instagram.com/p/YyYy/' },
    ]);
    expect(skippedInBatch).toBe(1);
    expect(items).toHaveLength(2);
  });

  it('filtra itens já reservados na rodada', () => {
    const reserved = new Set(['sc:abc']);
    const { items, skippedCrossType } = filterRadarMediaByReservedKeys(
      [
        { mediaId: 'reel_abc', permalink: 'https://www.instagram.com/reel/abc/' },
        { mediaId: 'post_z', permalink: 'https://www.instagram.com/p/ZZ/' },
      ],
      reserved
    );
    expect(skippedCrossType).toBe(1);
    expect(items).toHaveLength(1);
    expect(items[0]!.mediaId).toBe('post_z');
  });
});