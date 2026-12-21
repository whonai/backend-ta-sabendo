import WebSearchVenueNegativeCacheModel, {
  webSearchVenueNegativeExpiresAt,
} from '../../models/webSearchVenueNegativeCache';
import {
  extractGeminiResponseText,
  geminiGenerateContent,
} from '../vision/geminiGenerateContent';
import { getGeminiApiKey } from '../vision/geminiRuntimeStatus';
import { parseFlyerGeminiJsonPayload } from '../eventExtractor/flyerGeminiJsonParse';
import {
  cityGeoTargetFromSlug,
  nominatimAddressMatchesUf,
  validateGeocodeForCityTarget,
} from './ingestGeoValidation';
import { geocodeStructuredNominatim } from './nominatimStructuredGeocode';
import type { FlyerIaResolvedGeo } from './flyerIaGeoTypes';
import { municipalityToCitySlug } from '../../utils/eventsIngestSchedule';
import { lookupVenueByName } from './resolveVenueByName';
import { upsertWebSearchVenue } from './upsertWebSearchVenue';

const TAVILY_SEARCH_URL = 'https://api.tavily.com/search';
const TAVILY_FETCH_TIMEOUT_MS = 10_000;

export type WebSearchVenueAddressConfidence = 'high' | 'medium' | 'low';

export type WebSearchVenueAddressExtraction = {
  found: boolean;
  confidence: WebSearchVenueAddressConfidence;
  street: string | null;
  number: string | null;
  neighborhood: string | null;
  city: string | null;
  state: string | null;
  officialName: string | null;
};

export type WebSearchVenueGeoResult = {
  geo: FlyerIaResolvedGeo;
  venueId: string;
  address: string;
  canonicalVenueName: string;
};

const GENERIC_VENUE_RE = /^(local a confirmar|centro|online)$/i;

export function isWebSearchVenueFallbackEnabled(): boolean {
  const flag = String(process.env.FLYER_GEO_WEB_SEARCH_FALLBACK || '')
    .trim()
    .toLowerCase();
  if (flag !== 'true' && flag !== '1' && flag !== 'yes') {
    return false;
  }
  return Boolean(process.env.TAVILY_API_KEY?.trim());
}

export function normalizeWebSearchVenueCacheKey(venueName: string, city: string): string {
  const norm = (s: string) =>
    s
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .replace(/\s+/g, ' ');
  return `${norm(venueName)}|${norm(city)}`;
}

/** Nome de estabelecimento/espaco nomeado — não genérico como "centro" ou "local a confirmar". */
export function isConcreteFlyerVenueNameForWebSearch(venueName: string): boolean {
  const v = (venueName || '').trim();
  if (v.length < 4 || GENERIC_VENUE_RE.test(v)) {
    return false;
  }
  if (/^local a confirmar$/i.test(v)) {
    return false;
  }
  return true;
}

function buildTavilyQuery(venueName: string, city: string, state: string): string {
  return `"${venueName.trim()}" ${city.trim()} ${state.trim()} endereço`;
}

function buildStreetLine(street: string | null, number: string | null): string | undefined {
  const s = (street || '').trim();
  const n = (number || '').trim();
  if (s.length < 3) return undefined;
  if (n.length >= 1) return `${s}, ${n}`;
  return s;
}

function formatAddressLine(parts: {
  street: string;
  number: string | null;
  neighborhood: string | null;
  city: string;
  state: string;
}): string {
  const segments: string[] = [];
  const line = parts.number ? `${parts.street}, ${parts.number}` : parts.street;
  segments.push(line);
  const hood = (parts.neighborhood || '').trim();
  if (hood.length >= 2) segments.push(hood);
  segments.push(parts.city, `${parts.state.toUpperCase().slice(0, 2)}`, 'Brasil');
  return segments.join(', ');
}

export async function fetchTavilySearchResults(query: string): Promise<string> {
  const apiKey = process.env.TAVILY_API_KEY?.trim();
  if (!apiKey) return '';

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), TAVILY_FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(TAVILY_SEARCH_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        api_key: apiKey,
        query,
        search_depth: 'basic',
        max_results: 4,
      }),
      signal: controller.signal,
    });
    if (!res.ok) {
      return '';
    }
    const data = (await res.json()) as {
      results?: Array<{ title?: string; content?: string; snippet?: string }>;
    };
    const chunks: string[] = [];
    for (const row of data.results || []) {
      const title = String(row.title || '').trim();
      const body = String(row.content || row.snippet || '').trim();
      if (title) chunks.push(`Título: ${title}`);
      if (body) chunks.push(body);
    }
    return chunks.join('\n\n').slice(0, 12_000);
  } catch {
    return '';
  } finally {
    clearTimeout(timeoutId);
  }
}

const ADDRESS_EXTRACTION_PROMPT = `Você extrai endereços oficiais de estabelecimentos no Brasil a partir de trechos de resultados de busca web.
Regras:
- Use APENAS informações claramente presentes nos trechos; não invente logradouro, número ou bairro.
- Nunca retorne latitude/longitude.
- Se não houver endereço textual confiável, retorne found=false e confidence=low.
Responda APENAS JSON válido com exatamente estes campos:
{"found":boolean,"confidence":"high"|"medium"|"low","street":string|null,"number":string|null,"neighborhood":string|null,"city":string|null,"state":string|null,"officialName":string|null}`;

export async function extractVenueAddressFromWebSnippets(input: {
  venueName: string;
  city: string;
  state: string;
  snippets: string;
}): Promise<WebSearchVenueAddressExtraction | null> {
  if (!getGeminiApiKey()) return null;
  const snippets = input.snippets.trim();
  if (snippets.length < 20) return null;

  const userBlock = [
    ADDRESS_EXTRACTION_PROMPT,
    '',
    `local_buscado: ${input.venueName}`,
    `cidade_pista: ${input.city}`,
    `uf_pista: ${input.state}`,
    '---',
    'TRECHOS DE BUSCA:',
    snippets,
  ].join('\n');

  let raw = '';
  try {
    const payload = await geminiGenerateContent([{ text: userBlock }], {
      throttleMode: 'interactive',
      generationConfig: {
        temperature: 0.05,
        maxOutputTokens: 768,
        responseMimeType: 'application/json',
      },
    });
    raw = extractGeminiResponseText(payload);
  } catch {
    return null;
  }

  if (!raw) return null;

  let data: Record<string, unknown>;
  try {
    data = parseFlyerGeminiJsonPayload(raw) as Record<string, unknown>;
  } catch {
    return null;
  }

  const confidenceRaw = String(data.confidence || 'low').toLowerCase();
  const confidence: WebSearchVenueAddressConfidence =
    confidenceRaw === 'high' || confidenceRaw === 'medium' ? confidenceRaw : 'low';

  return {
    found: Boolean(data.found),
    confidence,
    street: data.street != null ? String(data.street).trim() || null : null,
    number: data.number != null ? String(data.number).trim() || null : null,
    neighborhood:
      data.neighborhood != null ? String(data.neighborhood).trim() || null : null,
    city: data.city != null ? String(data.city).trim() || null : null,
    state: data.state != null ? String(data.state).trim().toUpperCase().slice(0, 2) || null : null,
    officialName:
      data.officialName != null ? String(data.officialName).trim() || null : null,
  };
}

async function hasWebSearchNegativeCache(cacheKey: string): Promise<boolean> {
  try {
    const row = await WebSearchVenueNegativeCacheModel.findOne({ cacheKey }).lean();
    return Boolean(row);
  } catch {
    return false;
  }
}

async function recordWebSearchNegativeCache(cacheKey: string): Promise<void> {
  const now = new Date();
  try {
    await WebSearchVenueNegativeCacheModel.updateOne(
      { cacheKey },
      {
        $set: { createdAt: now, expiresAt: webSearchVenueNegativeExpiresAt(now) },
      },
      { upsert: true }
    );
  } catch {
    /* ignore */
  }
}

function geoFromVenueMatch(
  match: Awaited<ReturnType<typeof lookupVenueByName>>,
  city: string,
  state: string
): WebSearchVenueGeoResult | null {
  if (!match) return null;
  const municipalityName = match.municipalityName?.trim() || city;
  const municipalityUf = match.municipalityUf?.trim().toUpperCase().slice(0, 2) || state;
  const citySlug = municipalityToCitySlug(municipalityName, municipalityUf);
  const address = match.address?.trim() || match.name;
  return {
    geo: {
      lat: match.lat,
      lng: match.lng,
      geoPrecision: 'exact',
      citySlug,
      location: { type: 'Point', coordinates: [match.lng, match.lat] },
      resolvedAddress: address,
      venueId: match.id,
    },
    venueId: match.id,
    address,
    canonicalVenueName: match.name,
  };
}

/**
 * Plano B: Tavily + Gemini (endereço textual) + Nominatim + upsert em venues.
 * Retorna null se desabilitado, cache negativo, ou sem endereço confiável.
 */
export async function tryResolveFlyerVenueViaWebSearch(input: {
  venueName: string;
  neighborhood?: string;
  city: string;
  state: string;
}): Promise<WebSearchVenueGeoResult | null> {
  if (!isWebSearchVenueFallbackEnabled()) {
    return null;
  }

  const venueName = input.venueName.trim();
  const city = input.city.trim() || 'Feira de Santana';
  const state = (input.state || 'BA').trim().toUpperCase().slice(0, 2);

  if (!isConcreteFlyerVenueNameForWebSearch(venueName)) {
    return null;
  }

  const cacheKey = normalizeWebSearchVenueCacheKey(venueName, city);
  if (await hasWebSearchNegativeCache(cacheKey)) {
    return null;
  }

  const existingVenue = await lookupVenueByName(venueName, city);
  const fromDb = geoFromVenueMatch(existingVenue, city, state);
  if (fromDb) {
    return fromDb;
  }

  const query = buildTavilyQuery(venueName, city, state);
  const snippets = await fetchTavilySearchResults(query);
  if (!snippets) {
    return null;
  }

  const extracted = await extractVenueAddressFromWebSnippets({
    venueName,
    city,
    state,
    snippets,
  });

  if (!extracted || !extracted.found || extracted.confidence === 'low') {
    await recordWebSearchNegativeCache(cacheKey);
    return null;
  }

  const streetLine = buildStreetLine(extracted.street, extracted.number);
  const geoCity = (extracted.city || city).trim();
  const geoState = (extracted.state || state).trim().toUpperCase().slice(0, 2);
  if (!streetLine || geoCity.length < 2) {
    await recordWebSearchNegativeCache(cacheKey);
    return null;
  }

  const citySlug = municipalityToCitySlug(geoCity, geoState);
  const target = cityGeoTargetFromSlug(citySlug);

  const nominatimHit = await geocodeStructuredNominatim({
    street: streetLine,
    suburb: extracted.neighborhood || input.neighborhood?.trim() || undefined,
    city: target.cityName,
    state: target.stateName,
  });

  if (
    !nominatimHit ||
    !nominatimAddressMatchesUf(nominatimHit.address, geoState) ||
    !validateGeocodeForCityTarget(
      nominatimHit.lat,
      nominatimHit.lng,
      target,
      nominatimHit.address
    )
  ) {
    await recordWebSearchNegativeCache(cacheKey);
    return null;
  }

  const canonicalVenueName = extracted.officialName || venueName;
  const address = formatAddressLine({
    street: extracted.street!.trim(),
    number: extracted.number,
    neighborhood: extracted.neighborhood || input.neighborhood?.trim() || null,
    city: target.cityName,
    state: geoState,
  });

  const venueId = await upsertWebSearchVenue({
    normalizedCacheKey: cacheKey,
    name: canonicalVenueName,
    address,
    neighborhood: extracted.neighborhood || input.neighborhood?.trim() || '',
    lat: nominatimHit.lat,
    lng: nominatimHit.lng,
    municipalityName: target.cityName,
    municipalityUf: geoState,
  });

  return {
    geo: {
      lat: nominatimHit.lat,
      lng: nominatimHit.lng,
      geoPrecision: 'exact',
      citySlug,
      location: { type: 'Point', coordinates: [nominatimHit.lng, nominatimHit.lat] },
      resolvedAddress: address,
      venueId,
    },
    venueId,
    address,
    canonicalVenueName,
  };
}