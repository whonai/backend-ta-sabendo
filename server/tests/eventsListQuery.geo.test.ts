jest.mock('@ta-rolando/motor-sympla', () => ({
  INGEST_GEO_MAX_RADIUS_KM: 45,
}));

import { parseEventsListQuery } from '../src/services/events/eventsListQuery';

describe('parseEventsListQuery geo guard', () => {
  it('inclui fallback por coordinates quando usa lat/lng', () => {
    const { filter, scope } = parseEventsListQuery({
      lat: '-12.2575',
      lng: '-38.9668',
      radiusKm: '45',
    });

    expect(scope?.mode).toBe('geo');
    expect(filter.$or).toBeDefined();
    expect(Array.isArray(filter.$or)).toBe(true);
    const or = filter.$or as Record<string, unknown>[];
    expect(or.length).toBe(2);
    expect(or[0]).toHaveProperty('location');
    expect(or[1]).toHaveProperty('$and');
  });
});