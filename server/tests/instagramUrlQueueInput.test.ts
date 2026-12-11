import { splitInstagramUrlQueueInput } from '../src/services/instagram/instagramUrlQueueInput';

describe('splitInstagramUrlQueueInput', () => {
  it('aceita vírgulas entre URLs', () => {
    const input =
      'https://www.instagram.com/p/one/, https://www.instagram.com/reel/two/';
    expect(splitInstagramUrlQueueInput(input)).toEqual([
      'https://www.instagram.com/p/one/',
      'https://www.instagram.com/reel/two/',
    ]);
  });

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