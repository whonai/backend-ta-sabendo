import {
  imageUrlForPublicEventsList,
  PUBLIC_EVENTS_LIST_PLACEHOLDER_IMAGE,
  slimAppEventForPublicList,
} from '../src/services/events/publicEventsListPayload';
import type { AppEvent } from '../src/types';

const minimalEvent = (overrides: Partial<AppEvent> = {}): AppEvent =>
  ({
    id: 'evt-1',
    title: 'Show',
    description: 'Texto longo',
    category: 'shows',
    venueName: 'Local',
    address: 'Rua',
    neighborhood: 'Centro',
    coordinates: { lat: -12, lng: -38 },
    date: '2026-12-20',
    dayLabel: 'Sábado',
    startTime: '20:00',
    price: 'Grátis',
    imageUrl: 'https://cdn.example.com/a.jpg',
    interestedCount: 0,
    goingCount: 0,
    currentAttendees: 0,
    status: 'published',
    origin: 'user',
    confirmationsCount: 0,
    disputesCount: 0,
    evidenceCount: 0,
    reliabilityScore: 70,
    createdBy: {
      id: 'u1',
      name: 'Org',
      reputationLevel: 'Colaborador',
      trustworthinessScore: 80,
    },
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }) as AppEvent;

describe('publicEventsListPayload', () => {
  it('substitui data URL por placeholder na listagem', () => {
    const base64 = 'data:image/jpeg;base64,' + 'a'.repeat(64);
    expect(imageUrlForPublicEventsList(base64)).toBe(PUBLIC_EVENTS_LIST_PLACEHOLDER_IMAGE);
  });

  it('mantém URL https na listagem', () => {
    const url = 'https://cdn.example.com/flyer.jpg';
    expect(imageUrlForPublicEventsList(url)).toBe(url);
  });

  it('slim remove description e normaliza imagem', () => {
    const slim = slimAppEventForPublicList(
      minimalEvent({
        description: 'OCR gigante',
        imageUrl: 'data:image/png;base64,abcd1234567890',
      })
    );
    expect(slim.description).toBe('');
    expect(slim.imageUrl).toBe(PUBLIC_EVENTS_LIST_PLACEHOLDER_IMAGE);
  });
});