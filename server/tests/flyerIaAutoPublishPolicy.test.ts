import {
  evaluateFlyerAutoPublishDecision,
  FLYER_PENDING_REASON,
} from '../src/services/events/flyerIaAutoPublishPolicy';
import { addDaysToYmd, formatYmdInBahia } from '../src/utils/eventSchedule';

const SAMPLE_FUTURE_DATE = addDaysToYmd(formatYmdInBahia(), 20);

function basePublishedDoc(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    title: 'Samba na Pedra',
    date: SAMPLE_FUTURE_DATE,
    venueName: 'Pelourinho',
    neighborhood: 'Pelourinho',
    citySlug: 'salvador-ba',
    geoPrecision: 'exact',
    coordinates: { lat: -12.9714, lng: -38.5014 },
    incompleteFields: [],
    ...overrides,
  };
}

describe('evaluateFlyerAutoPublishDecision', () => {
  it('auto-publica com dados completos e geo exact', () => {
    const d = evaluateFlyerAutoPublishDecision(basePublishedDoc());
    expect(d.autoPublish).toBe(true);
  });

  it('pendencia missing_date sem data válida', () => {
    const d = evaluateFlyerAutoPublishDecision(
      basePublishedDoc({ date: 'invalid', incompleteFields: ['date'] })
    );
    expect(d.autoPublish).toBe(false);
    if (!d.autoPublish) {
      expect(d.pendingReason).toBe(FLYER_PENDING_REASON.MISSING_DATE);
    }
  });

  it('pendencia low_confidence_extraction para título genérico', () => {
    const d = evaluateFlyerAutoPublishDecision(basePublishedDoc({ title: 'Evento' }));
    expect(d.autoPublish).toBe(false);
    if (!d.autoPublish) {
      expect(d.pendingReason).toBe(FLYER_PENDING_REASON.LOW_CONFIDENCE_EXTRACTION);
    }
  });

  it('pendencia approximate_or_missing_location para city_center', () => {
    const d = evaluateFlyerAutoPublishDecision(
      basePublishedDoc({ geoPrecision: 'city_center', incompleteFields: ['coordinates'] })
    );
    expect(d.autoPublish).toBe(false);
    if (!d.autoPublish) {
      expect(d.pendingReason).toBe(FLYER_PENDING_REASON.APPROXIMATE_OR_MISSING_LOCATION);
    }
  });

  it('permite approximate com venueId e sem incompletos de local', () => {
    const d = evaluateFlyerAutoPublishDecision(
      basePublishedDoc({
        geoPrecision: 'approximate',
        venueId: 'venue-1',
        coordinates: { lat: -12.2575, lng: -38.9668 },
        citySlug: 'feira-de-santana-ba',
      })
    );
    expect(d.autoPublish).toBe(true);
  });
});