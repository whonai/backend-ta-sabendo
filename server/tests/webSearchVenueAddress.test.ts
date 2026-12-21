import {
  extractVenueAddressFromWebSnippets,
  isWebSearchVenueFallbackEnabled,
  normalizeWebSearchVenueCacheKey,
  tryResolveFlyerVenueViaWebSearch,
} from '../src/services/geo/webSearchVenueAddress';

jest.mock('../src/services/vision/geminiGenerateContent', () => ({
  geminiGenerateContent: jest.fn(),
  extractGeminiResponseText: jest.fn(),
}));

jest.mock('../src/services/vision/geminiRuntimeStatus', () => ({
  getGeminiApiKey: jest.fn(() => 'test-gemini-key'),
}));

jest.mock('../src/services/geo/resolveVenueByName', () => ({
  lookupVenueByName: jest.fn().mockResolvedValue(null),
}));

jest.mock('../src/services/geo/nominatimStructuredGeocode', () => ({
  geocodeStructuredNominatim: jest.fn(),
}));

jest.mock('../src/models/webSearchVenueNegativeCache', () => {
  const model = {
    findOne: jest.fn(),
    updateOne: jest.fn().mockResolvedValue({}),
  };
  return {
    __esModule: true,
    default: model,
    webSearchVenueNegativeExpiresAt: (from: Date) =>
      new Date(from.getTime() + 7 * 24 * 60 * 60 * 1000),
  };
});

jest.mock('../src/models/venue', () => ({
  __esModule: true,
  default: {
    updateOne: jest.fn().mockResolvedValue({}),
  },
}));

import { geminiGenerateContent, extractGeminiResponseText } from '../src/services/vision/geminiGenerateContent';
import { getGeminiApiKey } from '../src/services/vision/geminiRuntimeStatus';
import { lookupVenueByName } from '../src/services/geo/resolveVenueByName';
import { geocodeStructuredNominatim } from '../src/services/geo/nominatimStructuredGeocode';
import WebSearchVenueNegativeCacheModel from '../src/models/webSearchVenueNegativeCache';
import VenueModel from '../src/models/venue';

const geminiGenerateContentMock = geminiGenerateContent as jest.Mock;
const extractGeminiResponseTextMock = extractGeminiResponseText as jest.Mock;
const getGeminiApiKeyMock = getGeminiApiKey as jest.Mock;
const lookupVenueByNameMock = lookupVenueByName as jest.Mock;
const geocodeStructuredNominatimMock = geocodeStructuredNominatim as jest.Mock;
const negativeFindOneMock = WebSearchVenueNegativeCacheModel.findOne as jest.Mock;
const negativeUpdateOneMock = WebSearchVenueNegativeCacheModel.updateOne as jest.Mock;
const venueUpdateOneMock = VenueModel.updateOne as jest.Mock;

describe('webSearchVenueAddress', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env = { ...originalEnv };
    process.env.FLYER_GEO_WEB_SEARCH_FALLBACK = 'true';
    process.env.TAVILY_API_KEY = 'tavily-test-key';
    getGeminiApiKeyMock.mockReturnValue('test-gemini-key');
    lookupVenueByNameMock.mockResolvedValue(null);
    negativeFindOneMock.mockReturnValue({ lean: jest.fn().mockResolvedValue(null) });
    negativeUpdateOneMock.mockResolvedValue({});
    venueUpdateOneMock.mockResolvedValue({});
    extractGeminiResponseTextMock.mockImplementation((payload: unknown) => {
      const candidates = (payload as { candidates?: { content?: { parts?: { text?: string }[] } }[] })
        .candidates;
      return candidates?.[0]?.content?.parts?.[0]?.text ?? '';
    });
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  it('normaliza chave de cache negativo', () => {
    expect(normalizeWebSearchVenueCacheKey('  Bar do Zé ', 'Feira de Santana')).toBe(
      'bar do ze|feira de santana'
    );
  });

  it('isWebSearchVenueFallbackEnabled exige flag e chave Tavily', () => {
    expect(isWebSearchVenueFallbackEnabled()).toBe(true);
    delete process.env.TAVILY_API_KEY;
    expect(isWebSearchVenueFallbackEnabled()).toBe(false);
  });

  it('resolve via web: Tavily + Gemini + Nominatim + upsert em venues', async () => {
    const fetchMock = jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (!url.includes('tavily.com')) {
        throw new Error(`fetch inesperado: ${url}`);
      }
      return {
        ok: true,
        json: async () => ({
          results: [
            {
              title: 'Bar XPTO — Feira de Santana',
              content: 'Endereço: Rua Orlando Moscoso, 123, Centro, Feira de Santana, BA',
            },
          ],
        }),
      } as Response;
    });

    geminiGenerateContentMock.mockResolvedValue({
      candidates: [
        {
          content: {
            parts: [
              {
                text: JSON.stringify({
                  found: true,
                  confidence: 'high',
                  street: 'Rua Orlando Moscoso',
                  number: '123',
                  neighborhood: 'Centro',
                  city: 'Feira de Santana',
                  state: 'BA',
                  officialName: 'Bar XPTO',
                }),
              },
            ],
          },
        },
      ],
    });

    geocodeStructuredNominatimMock.mockResolvedValue({
      lat: -12.25,
      lng: -38.96,
      address: { state: 'Bahia', 'ISO3166-2-lvl4': 'BR-BA' },
    });

    const hit = await tryResolveFlyerVenueViaWebSearch({
      venueName: 'Bar XPTO',
      city: 'Feira de Santana',
      state: 'BA',
    });

    expect(hit).not.toBeNull();
    expect(hit?.venueId).toMatch(/^venue_ws_/);
    expect(hit?.geo.geoPrecision).toBe('exact');
    expect(hit?.geo.lat).toBe(-12.25);
    expect(venueUpdateOneMock).toHaveBeenCalledWith(
      { id: expect.stringMatching(/^venue_ws_/) },
      expect.objectContaining({
        $set: expect.objectContaining({ source: 'web_search_ai' }),
      }),
      { upsert: true }
    );
    expect(negativeUpdateOneMock).not.toHaveBeenCalled();

    fetchMock.mockRestore();
  });

  it('found false grava cache negativo e não chama Tavily de novo', async () => {
    const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({
        results: [{ title: 'Sem endereço', content: 'Apenas notícia genérica' }],
      }),
    } as Response);

    geminiGenerateContentMock.mockResolvedValue({
      candidates: [
        {
          content: {
            parts: [
              {
                text: JSON.stringify({
                  found: false,
                  confidence: 'low',
                  street: null,
                  number: null,
                  neighborhood: null,
                  city: null,
                  state: null,
                  officialName: null,
                }),
              },
            ],
          },
        },
      ],
    });

    const first = await tryResolveFlyerVenueViaWebSearch({
      venueName: 'Casa Mistério',
      city: 'Salvador',
      state: 'BA',
    });
    expect(first).toBeNull();
    expect(negativeUpdateOneMock).toHaveBeenCalledWith(
      { cacheKey: 'casa misterio|salvador' },
      expect.objectContaining({ $set: expect.any(Object) }),
      { upsert: true }
    );

    fetchMock.mockClear();
    negativeFindOneMock.mockReturnValue({
      lean: jest.fn().mockResolvedValue({ cacheKey: 'casa misterio|salvador' }),
    });

    const second = await tryResolveFlyerVenueViaWebSearch({
      venueName: 'Casa Mistério',
      city: 'Salvador',
      state: 'BA',
    });
    expect(second).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();

    fetchMock.mockRestore();
  });

  it('extractVenueAddressFromWebSnippets parseia JSON do Gemini', async () => {
    geminiGenerateContentMock.mockResolvedValue({ ok: true });
    extractGeminiResponseTextMock.mockReturnValue(
      JSON.stringify({
        found: true,
        confidence: 'medium',
        street: 'Av. Getúlio Vargas',
        number: '1000',
        neighborhood: null,
        city: 'Salvador',
        state: 'BA',
        officialName: 'Teatro XYZ',
      })
    );

    const parsed = await extractVenueAddressFromWebSnippets({
      venueName: 'Teatro XYZ',
      city: 'Salvador',
      state: 'BA',
      snippets: 'x'.repeat(40),
    });

    expect(parsed?.found).toBe(true);
    expect(parsed?.confidence).toBe('medium');
    expect(parsed?.street).toBe('Av. Getúlio Vargas');
  });
});