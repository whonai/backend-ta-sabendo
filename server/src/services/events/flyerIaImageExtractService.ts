import { extractFlyerEventsWithGemini } from '../eventExtractor/geminiFlyerFieldExtraction';
import type { GeminiFlyerExtractedFields } from '../eventExtractor/flyerIaExtractedFields';
import { enrichPrintExtractedEvent, type PrintImportEnrichedRow } from './printImportEnrichment';
import { assertFlyerImageBufferSize } from './flyerImageDataUrl';
import type { FlyerIaResolvedGeo } from '../geo/flyerIaGeocode';

export type FlyerIaExtractGeoJson = {
  lat: number | null;
  lng: number | null;
  geoPrecision: string | null;
  geoStatus?: string | null;
  citySlug: string | null;
  location: { type: 'Point'; coordinates: [number, number] } | null;
  resolvedAddress: string;
  found: boolean;
};

export type EnrichedFlyerExtractRow = {
  extracted: GeminiFlyerExtractedFields & { externalLink: string };
  geo: FlyerIaExtractGeoJson;
  venueId?: string;
  address: string;
  incompleteFields: string[];
  inferredFields: string[];
};

function mapEnrichedGeoToJson(geo: FlyerIaResolvedGeo & { found: boolean; resolvedAddress: string }): FlyerIaExtractGeoJson {
  const found = geo.found;
  if (!found) {
    return {
      lat: null,
      lng: null,
      geoPrecision: null,
      citySlug: null,
      location: null,
      resolvedAddress: geo.resolvedAddress,
      found: false,
    };
  }
  return {
    lat: geo.lat,
    lng: geo.lng,
    geoPrecision: geo.geoPrecision,
    geoStatus: geo.geoStatus ?? null,
    citySlug: geo.citySlug,
    location: geo.location,
    resolvedAddress: geo.resolvedAddress,
    found: true,
  };
}

export async function extractAndEnrichFlyerRowsFromImage(
  buffers: Buffer | Buffer[],
  mimeType: string | undefined,
  caption: string | undefined,
  externalLink: string,
  mimeTypes?: Array<string | undefined>,
  options?: {
    postTimestamp?: string | Date;
    referenceYmd?: string;
    logPrefix?: string;
    linkedVenueId?: string;
  }
): Promise<EnrichedFlyerExtractRow[]> {
  const imageBuffers = Array.isArray(buffers) ? buffers : [buffers];
  for (const buf of imageBuffers) {
    assertFlyerImageBufferSize(buf);
  }

  const extractedList = await extractFlyerEventsWithGemini({
    imageBuffers,
    mimeType,
    mimeTypes,
    caption,
    postTimestamp: options?.postTimestamp,
    referenceYmd: options?.referenceYmd,
    logPrefix: options?.logPrefix,
  });

  const events: EnrichedFlyerExtractRow[] = [];

  for (const extracted of extractedList) {
    const enriched: PrintImportEnrichedRow = await enrichPrintExtractedEvent(extracted, {
      linkedVenueId: options?.linkedVenueId,
    });
    events.push({
      extracted: { ...enriched.extracted, externalLink },
      geo: mapEnrichedGeoToJson(enriched.geo),
      venueId: enriched.venueId,
      address: enriched.address,
      incompleteFields: enriched.incompleteFields,
      inferredFields: enriched.inferredFields,
    });
  }

  return events;
}

export function formatFlyerExtractError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : 'Falha na extração do flyer';
  const lower = raw.toLowerCase();
  const jsonSyntaxNoise =
    lower.includes('expected double-quoted property name') ||
    lower.includes('unexpected token') ||
    lower.includes('json.parse') ||
    (lower.includes('position') && lower.includes('line') && lower.includes('column'));
  const message =
    lower.includes('fetch failed') || lower.includes('falha de rede')
      ? 'Não foi possível contactar o serviço de IA (rede). Aguarde ~1 minuto e tente de novo.'
      : lower.includes('gemini não configurado')
        ? raw
        : jsonSyntaxNoise
          ? 'Não conseguimos interpretar a programação deste print. Tente recortar a imagem ou dividir em partes menores.'
          : lower.includes('não foi possível ler a programação')
            ? 'Não conseguimos interpretar a programação deste print. Tente recortar a imagem ou dividir em partes menores.'
            : raw.startsWith('flyer ia:')
              ? raw.replace(/^flyer ia:\s*/i, '')
              : raw;
  const status =
    lower.includes('http 429') ? 429 : lower.includes('gemini não configurado') ? 503 : 502;
  return { status, message };
}