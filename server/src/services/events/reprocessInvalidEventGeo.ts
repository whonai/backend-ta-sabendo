import EventModel from '../../models/event';
import { ensureEventGeoOnPublish } from '../geo/ensureEventGeoOnPublish';
import {
  applyIngestKnownVenueHints,
  normalizeIngestNeighborhood,
} from '../geo/ingestKnownVenues';
import {
  isDegenerateGeoCoordinate,
  isMapPublishableEventCoordinate,
  readCitySlugFromDocument,
} from '../geo/ingestGeoValidation';
import { readEventGeoPoint } from '../../utils/eventGeoIntegrity';
import { PUBLIC_EVENT_STATUS_FILTER } from '../../utils/publicEvents';
import { buildCitySlugScopeFilter } from './publicEventsListFilter';

export const DEFAULT_REPROCESS_INVALID_GEO_CITY_SLUG = 'feira-de-santana-ba';

/** Sympla nacional costuma vir com pin de outra UF — não forçar geo em Feira. */
export const DEFAULT_REPROCESS_EXCLUDE_SOURCES = ['sympla'] as const;

export type ReprocessInvalidEventGeoOptions = {
  /** Máximo de eventos a re-geocodificar por execução (1–500). */
  limit?: number;
  /** Só lista candidatos — não grava no Mongo. */
  dryRun?: boolean;
  /** Inclui `pending` na fila admin além de eventos já públicos. */
  includePendingReview?: boolean;
  /** Progresso no terminal (CLI admin). */
  log?: (message: string) => void;
  /** Só eventos deste grupo de cidade (painel “Eventos por cidade”). */
  citySlug?: string;
  /** Origens ignoradas (ex.: sympla fora do escopo Feira/IG). */
  excludeSources?: string[];
};

export type ReprocessInvalidEventGeoSample = {
  id: string;
  venueName: string;
  status: string;
  before: string;
  after: string;
  outcome: 'fixed' | 'still_pending' | 'failed';
};

export type ReprocessInvalidEventGeoResult = {
  scanned: number;
  candidates: number;
  geocoded: number;
  stillPending: number;
  failed: number;
  dryRun: boolean;
  citySlug: string | null;
  excludeSources: string[];
  samples: ReprocessInvalidEventGeoSample[];
  totalEventsBefore: number;
  totalEventsAfter: number;
};

function formatGeoLabel(row: Record<string, unknown>): string {
  const point = readEventGeoPoint(row);
  const precision = String(row.geoPrecision ?? '—');
  if (!point) return `sem pin (${precision})`;
  return `${point.lat.toFixed(4)}, ${point.lng.toFixed(4)} (${precision})`;
}

/** Evento que precisa de nova geocodificação (pin ausente, [0,0] ou fora da região esperada). */
export function isEventGeoReprocessCandidate(row: Record<string, unknown>): boolean {
  if (row.geoPrecision === 'pending') return true;
  const citySlug = readCitySlugFromDocument(row);
  const point = readEventGeoPoint(row);
  if (!point) return false;
  if (isDegenerateGeoCoordinate(point.lat, point.lng)) return true;
  return !isMapPublishableEventCoordinate(point.lat, point.lng, citySlug);
}

function buildStatusFilter(includePendingReview: boolean): Record<string, unknown> {
  return includePendingReview
    ? { status: { $nin: ['rejected', 'filtered_out', 'closed'] } }
    : PUBLIC_EVENT_STATUS_FILTER;
}

function mergeMongoAnd(
  parts: Record<string, unknown>[]
): Record<string, unknown> {
  const clean = parts.filter((p) => Object.keys(p).length > 0);
  if (clean.length === 0) return {};
  if (clean.length === 1) return clean[0]!;
  return { $and: clean };
}

function buildReprocessScopeFilter(options: {
  includePendingReview: boolean;
  citySlug?: string;
  excludeSources?: string[];
}): Record<string, unknown> {
  const parts: Record<string, unknown>[] = [
    buildStatusFilter(options.includePendingReview),
  ];
  const slug = options.citySlug?.trim().toLowerCase();
  if (slug) {
    parts.push(buildCitySlugScopeFilter(slug));
  }
  const excluded = (options.excludeSources ?? [])
    .map((s) => s.trim().toLowerCase())
    .filter((s) => s.length > 0);
  if (excluded.length > 0) {
    parts.push({ source: { $nin: excluded } });
  }
  return mergeMongoAnd(parts);
}

/** Índice amigo — pega pending, [0,0] e lat positiva. */
function buildNarrowCandidateQuery(scope: Record<string, unknown>): Record<string, unknown> {
  return {
    ...scope,
    $or: [
      { geoPrecision: 'pending' },
      {
        'coordinates.lat': { $gte: -0.02, $lte: 0.02 },
        'coordinates.lng': { $gte: -0.02, $lte: 0.02 },
      },
      { 'coordinates.lat': { $gt: 0 } },
      { 'coordinates.lng': { $gt: 0 } },
    ],
  };
}

async function logGeoDiagnostics(
  scope: Record<string, unknown>,
  log: (message: string) => void
): Promise<void> {
  const [total, inScope, withCoords, pendingGeo] = await Promise.all([
    EventModel.countDocuments({}),
    EventModel.countDocuments(scope),
    EventModel.countDocuments({
      ...scope,
      'coordinates.lat': { $type: 'number' },
      'coordinates.lng': { $type: 'number' },
    }),
    EventModel.countDocuments({ ...scope, geoPrecision: 'pending' }),
  ]);
  log(
    `Diagnóstico: total=${total} no escopo=${inScope} com coords=${withCoords} geoPrecision=pending=${pendingGeo}`
  );
}

async function collectCandidateRows(
  scope: Record<string, unknown>,
  limit: number,
  log: (message: string) => void
): Promise<Record<string, unknown>[]> {
  const narrowLimit = Math.max(limit * 4, 120);
  const narrowQuery = buildNarrowCandidateQuery(scope);
  const narrowRows = (await EventModel.find(narrowQuery).lean().limit(narrowLimit)) as Record<
    string,
    unknown
  >[];
  log(`Query rápida: ${narrowRows.length} doc(s) (teto ${narrowLimit})`);

  const byId = new Map<string, Record<string, unknown>>();
  for (const row of narrowRows) {
    const id = String(row.id || '').trim();
    if (id) byId.set(id, row);
  }

  let matched = narrowRows.filter(isEventGeoReprocessCandidate).length;
  if (matched < limit) {
    const broadLimit = 800;
    log(
      `Poucos candidatos na query rápida (${matched}) — varredura ampla em até ${broadLimit} eventos com pin…`
    );
    const broadRows = (await EventModel.find({
      ...scope,
      'coordinates.lat': { $type: 'number' },
      'coordinates.lng': { $type: 'number' },
    })
      .sort({ updatedAt: -1 })
      .lean()
      .limit(broadLimit)) as Record<string, unknown>[];

    log(`Varredura ampla retornou ${broadRows.length} doc(s)`);
    for (const row of broadRows) {
      const id = String(row.id || '').trim();
      if (id && !byId.has(id)) byId.set(id, row);
    }
  }

  const merged = [...byId.values()];
  log(`União deduplicada: ${merged.length} doc(s) antes do filtro regional`);
  return merged;
}

function prepareRowForRegeocode(row: Record<string, unknown>): Record<string, unknown> {
  const doc = { ...row };
  const citySlug = readCitySlugFromDocument(doc);
  const point = readEventGeoPoint(doc);

  if (point && !isMapPublishableEventCoordinate(point.lat, point.lng, citySlug)) {
    delete doc.coordinates;
    delete doc.location;
    doc.geoPrecision = 'pending';
    doc.geoStatus = 'needs_review';
  }

  const venueHints = applyIngestKnownVenueHints({
    venueName: String(doc.venueName || '').trim(),
    neighborhood: normalizeIngestNeighborhood(String(doc.neighborhood || '')),
    citySlug,
    municipalityName: doc.municipalityName ? String(doc.municipalityName) : null,
  });
  doc.venueName = venueHints.venueName;
  doc.neighborhood = venueHints.neighborhood;

  return doc;
}

export async function reprocessInvalidEventGeo(
  options: ReprocessInvalidEventGeoOptions = {}
): Promise<ReprocessInvalidEventGeoResult> {
  const limit = Math.min(Math.max(Number(options.limit) || 80, 1), 500);
  const dryRun = options.dryRun === true;
  const includePendingReview = options.includePendingReview !== false;
  const citySlug = options.citySlug?.trim().toLowerCase() || null;
  const excludeSources = (options.excludeSources ?? [])
    .map((s) => s.trim().toLowerCase())
    .filter((s) => s.length > 0);
  const log = options.log ?? (() => undefined);

  const scope = buildReprocessScopeFilter({
    includePendingReview,
    citySlug: citySlug ?? undefined,
    excludeSources,
  });

  log(
    `limit=${limit} dryRun=${dryRun} includePendingReview=${includePendingReview} citySlug=${citySlug ?? '(todas)'} excludeSources=${excludeSources.length ? excludeSources.join(',') : '(nenhuma)'}`
  );
  await logGeoDiagnostics(scope, log);

  const totalEventsBefore = await EventModel.countDocuments({});
  log(`Contagem total de eventos (antes): ${totalEventsBefore}`);

  const rows = await collectCandidateRows(scope, limit, log);
  const candidates = rows.filter(isEventGeoReprocessCandidate).slice(0, limit);
  log(`Candidatos após filtro regional: ${candidates.length}`);
  if (candidates.length === 0) {
    log(
      'Nenhum pin inválido no escopo — confera se MONGODB_URI aponta ao cluster de produção.'
    );
  } else if (!dryRun) {
    log(
      'Geocodificação via Nominatim (~1,1 s por tentativa; várias por evento). Pode levar vários minutos.'
    );
  }

  const result: ReprocessInvalidEventGeoResult = {
    scanned: rows.length,
    candidates: candidates.length,
    geocoded: 0,
    stillPending: 0,
    failed: 0,
    dryRun,
    citySlug,
    excludeSources,
    samples: [],
    totalEventsBefore,
    totalEventsAfter: totalEventsBefore,
  };

  let index = 0;
  for (const row of candidates) {
    index += 1;
    const eventId = String(row.id || '').trim();
    if (!eventId) {
      result.failed += 1;
      log(`[${index}/${candidates.length}] ignorado — sem id`);
      continue;
    }

    const before = formatGeoLabel(row);
    const venueName = String(row.venueName || '—').trim() || '—';
    const status = String(row.status || '—');

    if (dryRun) {
      log(`[${index}/${candidates.length}] dry-run · ${eventId} · ${venueName} · ${before}`);
      result.samples.push({
        id: eventId,
        venueName,
        status,
        before,
        after: '(dry-run)',
        outcome: 'still_pending',
      });
      result.stillPending += 1;
      if (result.samples.length > 12) result.samples.length = 12;
      continue;
    }

    try {
      log(`[${index}/${candidates.length}] geocodificando · ${eventId} · ${venueName} · ${before}`);
      const prepared = prepareRowForRegeocode(row);
      const { doc: geocoded } = await ensureEventGeoOnPublish(prepared);
      const citySlug = readCitySlugFromDocument(geocoded);
      const afterPoint = readEventGeoPoint(geocoded);
      const fixed =
        afterPoint != null &&
        isMapPublishableEventCoordinate(afterPoint.lat, afterPoint.lng, citySlug);

      const nowIso = new Date().toISOString();
      const beforePoint = readEventGeoPoint(row);
      const $set: Record<string, unknown> = {
        venueName: geocoded.venueName,
        neighborhood: geocoded.neighborhood,
        geoPrecision: geocoded.geoPrecision,
        updatedAt: nowIso,
      };

      const update: Record<string, unknown> = { $set };

      if (
        beforePoint &&
        !isDegenerateGeoCoordinate(beforePoint.lat, beforePoint.lng)
      ) {
        $set.geoRawCoordinates = {
          lat: beforePoint.lat,
          lng: beforePoint.lng,
          capturedAt: nowIso,
        };
      }

      if (fixed && afterPoint) {
        $set.coordinates = { lat: afterPoint.lat, lng: afterPoint.lng };
        $set.location = {
          type: 'Point',
          coordinates: [afterPoint.lng, afterPoint.lat],
        };
        if (!geocoded.geoPrecision || geocoded.geoPrecision === 'pending') {
          $set.geoPrecision = 'approximate';
        }
        $set.geoStatus =
          geocoded.geoStatus === 'fallback_center' ? 'fallback_center' : 'verified';
      } else {
        $set.geoPrecision = 'pending';
        $set.geoStatus = 'needs_review';
        update.$unset = { coordinates: 1, location: 1 };
      }

      await EventModel.updateOne({ id: eventId }, update);

      const after = formatGeoLabel(geocoded);
      const outcome = fixed ? 'fixed' : 'still_pending';

      if (fixed) result.geocoded += 1;
      else result.stillPending += 1;

      log(`[${index}/${candidates.length}] ${outcome} · ${after}`);

      if (result.samples.length < 12) {
        result.samples.push({ id: eventId, venueName, status, before, after, outcome });
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      log(`[${index}/${candidates.length}] falhou · ${eventId} · ${message}`);
      result.failed += 1;
      if (result.samples.length < 12) {
        result.samples.push({
          id: eventId,
          venueName,
          status,
          before,
          after: 'erro',
          outcome: 'failed',
        });
      }
    }
  }

  result.totalEventsAfter = await EventModel.countDocuments({});
  log(`Contagem total de eventos (depois): ${result.totalEventsAfter}`);
  if (result.totalEventsAfter !== result.totalEventsBefore) {
    log(
      'AVISO: contagem de documentos mudou — esta migração deve usar só UPDATE (sem DELETE).'
    );
  }

  log(
    `Fim: geocoded=${result.geocoded} stillPending=${result.stillPending} failed=${result.failed}`
  );

  return result;
}