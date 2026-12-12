import {
  appEventFromConfirmedSnapshot,
  buildConfirmedEventSnapshotFromAppEvent,
} from '../src/services/events/confirmedEventSnapshot';
import type { AppEvent } from '../src/types';

const baseEvent = (): AppEvent => ({
  id: 'evt-1',
  title: ' Show na Praça ',
  description: 'desc',
  category: 'shows',
  venueName: 'Praça da Sé',
  address: 'Rua X',
  neighborhood: 'Centro',
  coordinates: { lat: -12.97, lng: -38.51 },
  date: '2026-03-10',
  startTime: '20:00',
  endTime: '23:00',
  price: 'Gratuito',
  imageUrl: 'https://example.com/flyer.jpg',
  interestedCount: 0,
  goingCount: 1,
  status: 'confirmed',
  origin: 'user',
  confirmationsCount: 0,
  disputesCount: 0,
  evidenceCount: 0,
  reliabilityScore: 50,
  createdBy: {
    id: 'u1',
    name: 'Test',
    reputationLevel: 'Novo',
    trustworthinessScore: 0,
  },
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  municipalityName: 'Salvador',
  municipalityUf: 'BA',
});

describe('buildConfirmedEventSnapshotFromAppEvent', () => {
  it('grava só campos textuais — sem imageUrl', () => {
    const snapshot = buildConfirmedEventSnapshotFromAppEvent(baseEvent());
    expect(snapshot).toEqual({
      title: 'Show na Praça',
      date: '2026-03-10',
      startTime: '20:00',
      endTime: '23:00',
      venueName: 'Praça da Sé',
      municipalityName: 'Salvador',
      municipalityUf: 'BA',
      category: 'shows',
    });
    expect(snapshot).not.toHaveProperty('imageUrl');
  });
});

describe('appEventFromConfirmedSnapshot', () => {
  it('marca histórico arquivado e mantém hasUserRsvpGoing', () => {
    const snapshot = buildConfirmedEventSnapshotFromAppEvent(baseEvent());
    const ev = appEventFromConfirmedSnapshot('evt-1', snapshot, '2026-01-02T00:00:00.000Z');
    expect(ev.isArchivedConfirmedOnly).toBe(true);
    expect(ev.hasUserRsvpGoing).toBe(true);
    expect(ev.imageUrl).toBe('');
    expect(ev.title).toBe('Show na Praça');
  });
});