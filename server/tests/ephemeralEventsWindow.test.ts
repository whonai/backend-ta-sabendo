import { shouldHideEphemeralFromPublicLists } from '../src/utils/ephemeralEvents';
import type { AppEvent } from '../src/types';
import { addDaysToYmd, formatYmdInBahia } from '../src/utils/eventSchedule';

function baseEvent(overrides: Partial<AppEvent>): AppEvent {
  return {
    id: 'user-event-1',
    title: 'Festa',
    description: '',
    category: 'shows',
    venueName: 'Local',
    address: '',
    neighborhood: 'Centro',
    coordinates: { lat: -12.2, lng: -38.9 },
    date: '2026-01-01',
    dayLabel: 'Amanhã',
    startTime: '22:00',
    price: 'Gratuito',
    imageUrl: 'https://example.com/img.jpg',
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
      id: 'u',
      name: 'U',
      reputationLevel: 'Colaborador',
      trustworthinessScore: 50,
    },
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    ...overrides,
  };
}

describe('shouldHideEphemeralFromPublicLists', () => {
  it('não esconde evento futuro (hoje à noite)', () => {
    const today = formatYmdInBahia();
    const now = new Date(`${today}T14:00:00-03:00`);
    const event = baseEvent({ date: today, startTime: '22:00' });
    expect(shouldHideEphemeralFromPublicLists(event, now)).toBe(false);
  });

  it('não esconde evento de amanhã', () => {
    const tomorrow = addDaysToYmd(formatYmdInBahia(), 1);
    const now = new Date();
    const event = baseEvent({ date: tomorrow, startTime: '20:00' });
    expect(shouldHideEphemeralFromPublicLists(event, now)).toBe(false);
  });

  it('esconde evento cujo início passou há mais de 3h', () => {
    const today = formatYmdInBahia();
    const now = new Date(`${today}T23:30:00-03:00`);
    const event = baseEvent({ date: today, startTime: '18:00' });
    expect(shouldHideEphemeralFromPublicLists(event, now)).toBe(true);
  });
});