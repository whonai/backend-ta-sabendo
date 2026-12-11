import { splitInstagramUrlQueueInput } from '../src/services/instagram/instagramUrlQueueInput';

describe('splitInstagramUrlQueueInput', () => {
  it('ignora linhas vazias e deduplica', () => {
    const input = [
      'https://www.instagram.com/p/AbC/',
      '',
      '  https://www.instagram.com/reel/XyZ_/  ',
      'https://www.instagram.com/p/AbC/',
    ].join('\n');
    expect(splitInstagramUrlQueueInput(input)).toEqual([
      'https://www.instagram.com/p/AbC/',
      'https://www.instagram.com/reel/XyZ_/',
    ]);
  });
});