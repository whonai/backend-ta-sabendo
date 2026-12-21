import {
  evaluateFlyerAutoPublishDecision,
  FLYER_PENDING_REASON,
  shouldDiscardIngestForAutoPublishDecision,
} from '../src/services/events/flyerIaAutoPublishPolicy';
import { addDaysToYmd, formatYmdInBahia } from '../src/utils/eventSchedule';

const SAMPLE_FUTURE_DATE = addDaysToYmd(formatYmdInBahia(), 20);

const BASE_HINTS = { geminiConfidence: 'high' as const, reviewReason: 'Dados completos e claros' };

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
    const d = evaluateFlyerAutoPublishDecision(basePublishedDoc(), BASE_HINTS);
    expect(d.autoPublish).toBe(true);
  });

  it('pendencia low_confidence_extraction sem confiança alta do Gemini', () => {
    const d = evaluateFlyerAutoPublishDecision(basePublishedDoc(), {
      geminiConfidence: 'medium',
      reviewReason: 'Sem data explícita',
    });
    expect(d.autoPublish).toBe(false);
    if (!d.autoPublish) {
      expect(d.pendingReason).toBe(FLYER_PENDING_REASON.LOW_CONFIDENCE_EXTRACTION);
    }
  });

  it('não pendencia missing_date com data válida alta confiança mesmo com date em incompleteFields', () => {
    const d = evaluateFlyerAutoPublishDecision(
      basePublishedDoc({ incompleteFields: ['date'] }),
      { ...BASE_HINTS, dateInferred: true }
    );
    expect(d.autoPublish).toBe(true);
  });

  it('auto-publica com data inferida e confiança alta do Gemini', () => {
    const d = evaluateFlyerAutoPublishDecision(
      basePublishedDoc({ incompleteFields: [] }),
      {
        ...BASE_HINTS,
        dateInferred: true,
        dateInPast: false,
      }
    );
    expect(d.autoPublish).toBe(true);
  });

  it('pendencia missing_date sem data válida', () => {
    const d = evaluateFlyerAutoPublishDecision(
      basePublishedDoc({ date: 'invalid', incompleteFields: ['date'] }),
      BASE_HINTS
    );
    expect(d.autoPublish).toBe(false);
    if (!d.autoPublish) {
      expect(d.pendingReason).toBe(FLYER_PENDING_REASON.MISSING_DATE);
    }
  });

  it('pendencia low_confidence_extraction para título genérico', () => {
    const d = evaluateFlyerAutoPublishDecision(basePublishedDoc({ title: 'Evento' }), BASE_HINTS);
    expect(d.autoPublish).toBe(false);
    if (!d.autoPublish) {
      expect(d.pendingReason).toBe(FLYER_PENDING_REASON.LOW_CONFIDENCE_EXTRACTION);
    }
  });

  it('pendencia approximate_or_missing_location para city_center', () => {
    const d = evaluateFlyerAutoPublishDecision(
      basePublishedDoc({ geoPrecision: 'city_center', incompleteFields: ['coordinates'] }),
      BASE_HINTS
    );
    expect(d.autoPublish).toBe(false);
    if (!d.autoPublish) {
      expect(d.pendingReason).toBe(FLYER_PENDING_REASON.APPROXIMATE_OR_MISSING_LOCATION);
    }
  });

  it('auto-publica largo nomeado em Salvador sem approximate_or_missing_location por coordinates', () => {
    const d = evaluateFlyerAutoPublishDecision(
      basePublishedDoc({
        title: 'Roda de Samba',
        venueName: 'Largo do Santo Antônio Além do Carmo',
        municipalityName: 'Salvador',
        citySlug: 'salvador-ba',
        neighborhood: '',
        geoPrecision: 'approximate',
        coordinates: { lat: -12.9747, lng: -38.5082 },
        incompleteFields: ['coordinates', 'address'],
      }),
      BASE_HINTS
    );
    expect(d.autoPublish).toBe(true);
  });

  it('permite approximate com venueId e sem incompletos de local', () => {
    const d = evaluateFlyerAutoPublishDecision(
      basePublishedDoc({
        geoPrecision: 'approximate',
        venueId: 'venue-1',
        coordinates: { lat: -12.2575, lng: -38.9668 },
        citySlug: 'feira-de-santana-ba',
      }),
      BASE_HINTS
    );
    expect(d.autoPublish).toBe(true);
  });

  it('auto-publica praça/largo em Salvador só com citySlug (sem municipalityName no doc)', () => {
    const salvadorBatch = [
      {
        title: 'Viva o Samba',
        date: SAMPLE_FUTURE_DATE,
        venueName: 'Praça Mestre Neguinho das Artes',
      },
      {
        title: 'Tributo a Gonzagão',
        date: SAMPLE_FUTURE_DATE,
        venueName: 'Largo do Santo Antônio Além do Carmo',
      },
    ];

    for (const row of salvadorBatch) {
      const d = evaluateFlyerAutoPublishDecision(
        {
          title: row.title,
          date: row.date,
          venueName: row.venueName,
          citySlug: 'salvador-ba',
          geoPrecision: 'city_center',
          coordinates: { lat: -12.9747, lng: -38.5082 },
          incompleteFields: ['coordinates', 'address', 'date'],
        },
        { ...BASE_HINTS, dateInPast: false }
      );
      expect(d.autoPublish).toBe(true);
    }
  });

  it('não pendencia missing_date com data no passo, confiança alta e YMD válido', () => {
    const pastYmd = addDaysToYmd(formatYmdInBahia(), -1);
    const d = evaluateFlyerAutoPublishDecision(
      basePublishedDoc({
        date: pastYmd,
        venueName: 'Praça Municipal',
        municipalityName: 'Salvador',
        incompleteFields: ['date'],
      }),
      { ...BASE_HINTS, dateInPast: true }
    );
    expect(d.autoPublish).toBe(true);
  });
});

describe('shouldDiscardIngestForAutoPublishDecision', () => {
  const prev = process.env.RADAR_AUTO_REJECT_LOW_CONFIDENCE;

  afterEach(() => {
    if (prev === undefined) delete process.env.RADAR_AUTO_REJECT_LOW_CONFIDENCE;
    else process.env.RADAR_AUTO_REJECT_LOW_CONFIDENCE = prev;
  });

  it('descarta só low_confidence quando flag ativa e ingest automático', () => {
    process.env.RADAR_AUTO_REJECT_LOW_CONFIDENCE = 'true';
    const low = evaluateFlyerAutoPublishDecision(basePublishedDoc({ title: 'Evento' }), BASE_HINTS);
    expect(
      shouldDiscardIngestForAutoPublishDecision(
        { ingestAutoPublishEnabled: true, publishNow: false },
        low
      )
    ).toBe(true);
    expect(
      shouldDiscardIngestForAutoPublishDecision(
        { ingestAutoPublishEnabled: false },
        low
      )
    ).toBe(false);
  });

  it('não descarta outros motivos de pending', () => {
    process.env.RADAR_AUTO_REJECT_LOW_CONFIDENCE = 'true';
    const missingDate = evaluateFlyerAutoPublishDecision(
      basePublishedDoc({ date: 'invalid', incompleteFields: ['date'] }),
      BASE_HINTS
    );
    expect(
      shouldDiscardIngestForAutoPublishDecision(
        { ingestAutoPublishEnabled: true },
        missingDate
      )
    ).toBe(false);
  });
});