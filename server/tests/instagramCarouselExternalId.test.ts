import { describe, expect, it, jest, beforeEach } from '@jest/globals';

jest.mock('../src/models/event', () => ({
  __esModule: true,
  default: {
    find: jest.fn(),
  },
}));

import EventModel from '../src/models/event';
import {
  instagramExternalIdFromMediaId,
  instagramIngestExternalId,
  isInstagramCarouselSlideMediaId,
} from '../src/services/events/instagramEventsCollectionDoc';
import {
  existingInstagramEventIdForMediaId,
  findExistingInstagramEventIdsByMediaIds,
} from '../src/services/instagram/eventDuplicateDetection';

const POST_ID = 'CAROUSEL_POST';

describe('instagram carousel externalId', () => {
  const slideMediaIds = [
    `${POST_ID}__slide_0_childA`,
    `${POST_ID}__slide_1_childB`,
    `${POST_ID}__slide_2_childC`,
  ] as const;

  it('identifica mediaId de slide de carrossel', () => {
    for (const id of slideMediaIds) {
      expect(isInstagramCarouselSlideMediaId(id)).toBe(true);
    }
    expect(isInstagramCarouselSlideMediaId(POST_ID)).toBe(false);
    expect(isInstagramCarouselSlideMediaId('reel_ABC123')).toBe(false);
  });

  it('preserva sufixo do slide na chave de idempotência', () => {
    const externalIds = slideMediaIds.map((id) => instagramExternalIdFromMediaId(id));
    expect(externalIds).toEqual([
      `${POST_ID}__slide_0_childA`,
      `${POST_ID}__slide_1_childB`,
      `${POST_ID}__slide_2_childC`,
    ]);
    expect(new Set(externalIds).size).toBe(3);
  });

  it('post único sem slide mantém comportamento legado', () => {
    expect(instagramExternalIdFromMediaId('SHORTCODE123')).toBe('SHORTCODE123');
    expect(instagramIngestExternalId('SHORTCODE123', 0, 2)).toBe('SHORTCODE123__0');
    expect(instagramIngestExternalId('SHORTCODE123', 1, 2)).toBe('SHORTCODE123__1');
    expect(instagramIngestExternalId('SHORTCODE123', 0, 1)).toBe('SHORTCODE123');
  });

  it('vários eventos no mesmo slide compõem chave com índice após o slide', () => {
    const mediaId = slideMediaIds[0]!;
    expect(instagramIngestExternalId(mediaId, 0, 3)).toBe(`${mediaId}__0`);
    expect(instagramIngestExternalId(mediaId, 2, 3)).toBe(`${mediaId}__2`);
  });

  it('re-rodar o carrossel resolve os mesmos externalIds (idempotência de chave)', () => {
    const firstRun = slideMediaIds.map((id) => instagramExternalIdFromMediaId(id));
    const secondRun = slideMediaIds.map((id) => instagramExternalIdFromMediaId(id));
    expect(secondRun).toEqual(firstRun);
  });
});

describe('findExistingInstagramEventIdsByMediaIds — carrossel', () => {
  const slideMediaIds = [
    'CAROUSEL_POST__slide_0_a',
    'CAROUSEL_POST__slide_1_b',
    'CAROUSEL_POST__slide_2_c',
  ];

  beforeEach(() => {
    jest.resetAllMocks();
  });

  it('mapeia cada slide ao evento com externalId distinto já persistido', async () => {
    const persistedExternalIds = slideMediaIds.map((id) =>
      instagramExternalIdFromMediaId(id)
    );

    (EventModel.find as jest.Mock).mockReturnValue({
      select: () => ({
        lean: async () =>
          persistedExternalIds.map((externalId, index) => ({
            id: `evt-${index}`,
            externalId,
          })),
      }),
    });

    const lookup = await findExistingInstagramEventIdsByMediaIds([...slideMediaIds]);
    expect(lookup.get(slideMediaIds[0]!)).toBe('evt-0');
    expect(lookup.get(slideMediaIds[1]!)).toBe('evt-1');
    expect(lookup.get(slideMediaIds[2]!)).toBe('evt-2');
    expect(lookup.size).toBe(3);
  });

  it('não colapsa slide 2 no externalId do slide 1', async () => {
    const slide0Key = instagramExternalIdFromMediaId(slideMediaIds[0]!);
    const slide1Key = instagramExternalIdFromMediaId(slideMediaIds[1]!);
    expect(slide0Key).not.toBe(slide1Key);

    (EventModel.find as jest.Mock).mockReturnValue({
      select: () => ({
        lean: async () => [{ id: 'only-slide-0', externalId: slide0Key }],
      }),
    });

    const lookup = await findExistingInstagramEventIdsByMediaIds([...slideMediaIds]);
    expect(existingInstagramEventIdForMediaId(slideMediaIds[0]!, lookup)).toBe('only-slide-0');
    expect(existingInstagramEventIdForMediaId(slideMediaIds[1]!, lookup)).toBeUndefined();
    expect(existingInstagramEventIdForMediaId(slideMediaIds[2]!, lookup)).toBeUndefined();
  });
});