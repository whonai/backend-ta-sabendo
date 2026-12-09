import { expandApifyRowToImageTargets, mapApifyRowsToPosts } from '../src/instagram/apifyMediaMapping';

describe('apifyMediaMapping', () => {
  it('expande carrossel childPosts em várias imagens', () => {
    const targets = expandApifyRowToImageTargets({
      id: 'parent1',
      caption: 'Show hoje',
      childPosts: [
        { id: 'c1', displayUrl: 'https://cdn.example/a.jpg' },
        { id: 'c2', displayUrl: 'https://cdn.example/b.jpg' },
      ],
    });
    expect(targets).toHaveLength(2);
    expect(targets[0].url).toContain('a.jpg');
    expect(targets[1].idSuffix).toContain('slide_1');
  });

  it('Sidecar em linhas separadas (mesmo shortCode) geram mediaId distinto', () => {
    const rows = [0, 1, 2].map((index) => ({
      shortCode: 'CAROUSEL1',
      id: 'CAROUSEL1',
      type: 'Sidecar',
      carouselIndex: index,
      displayUrl: `https://cdn.example/slide-${index}.jpg`,
    }));
    const posts = mapApifyRowsToPosts(rows, 'venue_ig');
    expect(posts).toHaveLength(3);
    const ids = posts.map((p) => p.mediaId);
    expect(new Set(ids).size).toBe(3);
  });

  it('linhas repetidas do mesmo shortCode geram mediaId distinto', () => {
    const rows = [0, 1].map((i) => ({
      shortCode: 'SAMEPOST',
      id: 'SAMEPOST',
      displayUrl: `https://cdn.example/${i}.jpg`,
    }));
    const posts = mapApifyRowsToPosts(rows, 'acenasalvador');
    expect(posts).toHaveLength(2);
    expect(posts[0]!.mediaId).not.toBe(posts[1]!.mediaId);
  });

  it('gera mediaId distinto por slide em posts', () => {
    const posts = mapApifyRowsToPosts(
      [
        {
          id: 'post99',
          username: 'varandinha_fsa',
          caption: 'Line-up',
          childPosts: [
            { id: 's0', displayUrl: 'https://cdn.example/1.jpg' },
            { id: 's1', displayUrl: 'https://cdn.example/2.jpg' },
          ],
        },
      ],
      'varandinha_fsa'
    );
    expect(posts).toHaveLength(2);
    expect(posts[0].mediaId).toContain('post99');
    expect(posts[1].mediaId).not.toBe(posts[0].mediaId);
    expect(posts[0].caption).toBe('Line-up');
  });
});