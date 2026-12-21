import VenueModel from '../../models/venue';
import { seedVenues } from '../../seedData';
import {
  buildOverpassQuery,
  instagramUsernameFromOsmTags,
  osmElementToVenue,
  OsmElement,
} from '../../osm/mapOsmToVenue';
import { isOsmDiscoveryPriority } from '../../osm/osmVenuePriority';
import { ensureMunicipalityOnRecord } from '../geo/municipalityResolver';
import { upsertInstagramRadarProfileForVenue } from '../instagram/upsertInstagramRadarProfileForVenue';

export type OsmBbox = { south: number; west: number; north: number; east: number };

export function defaultOsmBbox(): OsmBbox {
  return {
    south: parseFloat(process.env.OSM_BBOX_SOUTH || '-12.32'),
    west: parseFloat(process.env.OSM_BBOX_WEST || '-39.02'),
    north: parseFloat(process.env.OSM_BBOX_NORTH || '-12.19'),
    east: parseFloat(process.env.OSM_BBOX_EAST || '-38.90'),
  };
}

const DEFAULT_OVERPASS = 'https://overpass.kumi.systems/api/interpreter';

function overpassUserAgent(): string {
  const fromEnv = String(process.env.OVERPASS_USER_AGENT || '').trim();
  if (fromEnv) return fromEnv;
  return 'TaRolandoFeira/1.0 (+https://github.com/whonai/backend-ta-sabendo; admin import-osm)';
}

function overpassEndpoints(): string[] {
  const fromEnv = String(process.env.OVERPASS_URL || '').trim();
  const candidates = [
    fromEnv,
    DEFAULT_OVERPASS,
    'https://overpass-api.de/api/interpreter',
  ].filter(Boolean);
  return [...new Set(candidates)];
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

const RETRYABLE_OVERPASS = new Set([429, 502, 503, 504]);

export async function fetchOverpassElements(query: string): Promise<OsmElement[]> {
  const urls = overpassEndpoints();
  const timeoutMs = Math.min(
    180_000,
    Math.max(30_000, Number(process.env.OVERPASS_FETCH_TIMEOUT_MS || '120000'))
  );
  let lastError: Error | undefined;

  for (const overpassUrl of urls) {
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const res = await fetch(overpassUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            'User-Agent': overpassUserAgent(),
          },
          body: `data=${encodeURIComponent(query)}`,
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (!res.ok) {
          const text = await res.text();
          const err = new Error(`Overpass HTTP ${res.status} @ ${overpassUrl}: ${text.slice(0, 300)}`);
          if (RETRYABLE_OVERPASS.has(res.status)) {
            lastError = err;
            await sleep(attempt === 1 ? 2500 : 5000);
            continue;
          }
          throw err;
        }
        const json = (await res.json()) as { elements?: OsmElement[] };
        return json.elements || [];
      } catch (err: unknown) {
        lastError = err instanceof Error ? err : new Error(String(err));
        const retriable =
          lastError.name === 'TimeoutError' ||
          lastError.message.includes('HTTP 504') ||
          lastError.message.includes('HTTP 502') ||
          lastError.message.includes('HTTP 429');
        if (retriable && attempt < 2) {
          await sleep(3000);
          continue;
        }
      }
    }
  }

  throw (
    lastError ??
    new Error('Overpass: nenhum espelho respondeu. Tente de novo em alguns minutos ou ajuste OVERPASS_URL.')
  );
}

export async function ensureCuratedVenues(): Promise<void> {
  for (const v of seedVenues) {
    await VenueModel.findOneAndUpdate({ id: v.id }, { ...v, source: 'curated' }, { upsert: true });
  }
}

function sleepBetweenBatches(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

export type OsmImportResult = {
  bbox: OsmBbox;
  elementsReceived: number;
  upserted: number;
  skipped: number;
  skippedDeprioritized: number;
  withInstagram: number;
  totalVenues: number;
};

/** Importa locais do OSM em lotes (pausa curta entre lotes no Mongo). */
export async function importOsmVenues(
  bbox: OsmBbox = defaultOsmBbox(),
  batchSize = 40
): Promise<OsmImportResult> {
  await ensureCuratedVenues();

  const query = buildOverpassQuery(bbox.south, bbox.west, bbox.north, bbox.east);
  const elements = await fetchOverpassElements(query);

  let upserted = 0;
  let skipped = 0;
  let skippedDeprioritized = 0;
  let withInstagram = 0;

  for (let i = 0; i < elements.length; i += batchSize) {
    const chunk = elements.slice(i, i + batchSize);
    for (const el of chunk) {
      if (!isOsmDiscoveryPriority(el)) {
        skippedDeprioritized += 1;
        continue;
      }
      const venue = osmElementToVenue(el);
      if (!venue) {
        skipped += 1;
        continue;
      }
      const tags = el.tags || {};
      const ig = instagramUsernameFromOsmTags(tags);
      const doc: Record<string, unknown> = {
        ...venue,
        source: 'osm',
        osmType: el.type,
        osmId: el.id,
        osmAmenity: tags.amenity || tags.leisure || '',
        osmBrand: tags.brand || '',
        osmBar: tags.bar === 'yes',
        discoveryEligible: true,
      };
      if (ig) {
        doc.instagramUsername = ig;
        doc.instagramSource = 'osm';
        withInstagram += 1;
      }
      ensureMunicipalityOnRecord(doc);
      await VenueModel.findOneAndUpdate({ id: venue.id }, doc, { upsert: true });
      if (ig) {
        try {
          await upsertInstagramRadarProfileForVenue({ handle: ig, venueId: venue.id });
        } catch (radarErr: unknown) {
          const msg = radarErr instanceof Error ? radarErr.message : String(radarErr);
          // eslint-disable-next-line no-console
          console.warn(
            `[OSM] Radar IG: falha ao vincular @${ig} → ${venue.id}: ${msg.slice(0, 160)}`
          );
        }
      }
      upserted += 1;
    }
    if (i + batchSize < elements.length) {
      await sleepBetweenBatches(80);
    }
  }

  const totalVenues = await VenueModel.countDocuments();
  return {
    bbox,
    elementsReceived: elements.length,
    upserted,
    skipped,
    skippedDeprioritized,
    withInstagram,
    totalVenues,
  };
}
