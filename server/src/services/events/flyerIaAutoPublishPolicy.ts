import type { FlyerExtractConfidence } from '../eventExtractor/flyerIaGeminiConfidence';
import type { GeoPrecision } from '../geo/ingestGeoValidation';
import {
  isMapPublishableEventCoordinate,
  readCitySlugFromDocument,
} from '../geo/ingestGeoValidation';
import { isValidYmd } from '../../utils/eventSchedule';
import { isFlyerNamedOpenSpaceVenue } from '../eventExtractor/flyerNamedOpenSpaceVenue';
import { isDateBeyondPublicListHorizon } from './printImportEnrichment';
import { isHighConfidenceValidFlyerDateYmd } from './flyerTrustedEventDate';
import { resolveMunicipalityByCitySlug } from '../geo/municipalityResolver';

/** Motivos estáveis para pendência na ingestão automática (auditoria / admin). */
export const FLYER_PENDING_REASON = {
  MISSING_DATE: 'missing_date',
  APPROXIMATE_OR_MISSING_LOCATION: 'approximate_or_missing_location',
  INCOMPLETE_FIELDS: 'incomplete_fields',
  LOW_CONFIDENCE_EXTRACTION: 'low_confidence_extraction',
  /** Só descarte: um admin apagou o evento e a ingestão automática não o recria. */
  DELETED_BY_ADMIN: 'deleted_by_admin',
} as const;

export type FlyerPendingReason =
  (typeof FLYER_PENDING_REASON)[keyof typeof FLYER_PENDING_REASON];

export const FLYER_PUBLISH_SOURCE_AUTO = 'auto_high_confidence';

export class FlyerIngestDiscardedError extends Error {
  constructor(
    readonly pendingReason: FlyerPendingReason,
    readonly detail?: string
  ) {
    super(detail?.trim() || pendingReason);
    this.name = 'FlyerIngestDiscardedError';
  }
}

/** Quando true, ingest Radar/Motor descarta itens de baixa confiança em vez de criar pending. */
export function isRadarAutoRejectLowConfidenceEnabled(): boolean {
  const raw = String(process.env.RADAR_AUTO_REJECT_LOW_CONFIDENCE ?? '').trim().toLowerCase();
  return raw === '1' || raw === 'true' || raw === 'yes';
}

export function shouldDiscardIngestForAutoPublishDecision(
  body: { ingestAutoPublishEnabled?: boolean; publishNow?: boolean },
  decision: FlyerAutoPublishDecision
): boolean {
  if (body.publishNow || body.ingestAutoPublishEnabled !== true) return false;
  if (!isRadarAutoRejectLowConfidenceEnabled()) return false;
  if (decision.autoPublish) return false;
  return decision.pendingReason === FLYER_PENDING_REASON.LOW_CONFIDENCE_EXTRACTION;
}

const GENERIC_TITLE_RE =
  /^(evento|programa[cç][aã]o|agenda|show|festa|apresenta[cç][aã]o|cultural)(\s|$|[:\-–])/i;

export type FlyerExtractionHints = {
  titleInferred?: boolean;
  dateInferred?: boolean;
  dateInPast?: boolean;
  geminiConfidence?: FlyerExtractConfidence;
  reviewReason?: string;
};

export type FlyerAutoPublishDecision =
  | { autoPublish: true; criteriaSummary: string }
  | { autoPublish: false; pendingReason: FlyerPendingReason; detail: string };

function readIncompleteFields(doc: Record<string, unknown>): string[] {
  const raw = doc.incompleteFields;
  if (!Array.isArray(raw)) return [];
  return raw.map((v) => String(v).trim()).filter(Boolean);
}

function isGenericOrWeakTitle(title: string): boolean {
  const t = title.trim();
  if (t.length < 3) return true;
  if (GENERIC_TITLE_RE.test(t)) return true;
  return false;
}

function readMunicipalityLabel(doc: Record<string, unknown>): string {
  const direct = String(doc.municipalityName ?? doc.city ?? '').trim();
  if (direct.length >= 2) {
    return direct;
  }
  const slug = String(doc.citySlug ?? doc.city_slug ?? '').trim().toLowerCase();
  if (!slug) {
    return '';
  }
  const resolved = resolveMunicipalityByCitySlug(slug);
  return String(resolved?.municipalityName ?? '').trim();
}

function incompleteFieldsBlockingAutoPublish(
  incomplete: string[],
  doc: Record<string, unknown>,
  hints: FlyerExtractionHints | undefined,
  dateYmd: string
): string[] {
  let remaining = [...incomplete];

  if (isHighConfidenceValidFlyerDateYmd(dateYmd, hints?.geminiConfidence)) {
    remaining = remaining.filter((f) => f !== 'date');
  }

  const venueName = String(doc.venueName ?? '').trim();
  const municipality = readMunicipalityLabel(doc);
  if (isFlyerNamedOpenSpaceVenue(venueName) && municipality.length >= 2) {
    remaining = remaining.filter(
      (f) =>
        f !== 'coordinates' &&
        f !== 'address' &&
        f !== 'neighborhood' &&
        f !== 'municipalityName'
    );
  }

  if (municipality.length >= 2) {
    remaining = remaining.filter((f) => f !== 'municipalityName');
  }

  return remaining;
}

function locationIncompleteFields(
  incomplete: string[],
  doc: Record<string, unknown>
): boolean {
  const venueName = String(doc.venueName ?? '').trim();
  const municipality = readMunicipalityLabel(doc);
  const openSpaceConfirmed =
    isFlyerNamedOpenSpaceVenue(venueName) && municipality.length >= 2;

  const locationKeys = ['venueName', 'address', 'coordinates', 'municipalityName', 'neighborhood'];

  return incomplete.some((f) => {
    if (!locationKeys.includes(f)) {
      return false;
    }
    if (
      openSpaceConfirmed &&
      (f === 'coordinates' || f === 'address' || f === 'neighborhood')
    ) {
      return false;
    }
    return true;
  });
}

function geoPrecisionReliableForAutoPublish(
  precision: GeoPrecision | string | undefined,
  venueId: string | undefined,
  neighborhood: string | undefined,
  isOnline: boolean,
  venueName: string,
  municipality: string
): boolean {
  if (isOnline) return true;
  const p = String(precision || '').trim() as GeoPrecision;
  if (p === 'exact') return true;
  if (p === 'approximate' || p === 'city_center' || p === 'neighborhood') {
    if (venueId || neighborhood?.trim()) return true;
    if (isFlyerNamedOpenSpaceVenue(venueName) && municipality.length >= 2) {
      return true;
    }
  }
  return false;
}

/** Avalia alta confiança no documento já normalizado para geo (após `prepareFlyerPersistDoc`). */
export function evaluateFlyerAutoPublishDecision(
  doc: Record<string, unknown>,
  hints?: FlyerExtractionHints
): FlyerAutoPublishDecision {
  const title = String(doc.title ?? '').trim();
  const dateYmd = String(doc.date ?? '').trim();
  const incompleteRaw = readIncompleteFields(doc);
  const incomplete = incompleteFieldsBlockingAutoPublish(
    incompleteRaw,
    doc,
    hints,
    dateYmd
  );
  const isOnline = Boolean(doc.isOnline);
  const venueName = String(doc.venueName ?? '').trim();
  const neighborhood = String(doc.neighborhood ?? '').trim();
  const venueId = String(doc.venueId ?? '').trim() || undefined;
  const geoPrecision = doc.geoPrecision as GeoPrecision | string | undefined;

  if (hints?.geminiConfidence !== 'high') {
    const detail =
      hints?.reviewReason?.trim() ||
      (hints?.geminiConfidence
        ? `confiança Gemini=${hints.geminiConfidence}`
        : 'confiança Gemini ausente ou abaixo de alta');
    return {
      autoPublish: false,
      pendingReason: FLYER_PENDING_REASON.LOW_CONFIDENCE_EXTRACTION,
      detail,
    };
  }

  const dateMarkedIncomplete = incompleteRaw.includes('date');
  if (!isValidYmd(dateYmd)) {
    return {
      autoPublish: false,
      pendingReason: FLYER_PENDING_REASON.MISSING_DATE,
      detail: `data inválida ou ausente (${dateYmd || '—'})`,
    };
  }

  if (dateMarkedIncomplete) {
    const trustedDate = isHighConfidenceValidFlyerDateYmd(
      dateYmd,
      hints?.geminiConfidence
    );
    if (!trustedDate) {
      const detail = hints?.dateInPast
        ? `data no passado (${dateYmd}) — revisar antes de publicar`
        : `data marcada incompleta (${dateYmd})`;
      return {
        autoPublish: false,
        pendingReason: FLYER_PENDING_REASON.MISSING_DATE,
        detail,
      };
    }
  }
  if (isDateBeyondPublicListHorizon(dateYmd)) {
    return {
      autoPublish: false,
      pendingReason: FLYER_PENDING_REASON.MISSING_DATE,
      detail: `data fora do horizonte público (${dateYmd})`,
    };
  }

  if (
    hints?.titleInferred ||
    (hints?.dateInferred && hints.geminiConfidence !== 'high') ||
    isGenericOrWeakTitle(title) ||
    incomplete.includes('title')
  ) {
    return {
      autoPublish: false,
      pendingReason: FLYER_PENDING_REASON.LOW_CONFIDENCE_EXTRACTION,
      detail: 'título/data inferidos ou título genérico — revisar extração',
    };
  }

  if (incomplete.length > 0) {
    if (locationIncompleteFields(incomplete, doc)) {
      return {
        autoPublish: false,
        pendingReason: FLYER_PENDING_REASON.APPROXIMATE_OR_MISSING_LOCATION,
        detail: `campos de local incompletos: ${incomplete.join(', ')}`,
      };
    }
    return {
      autoPublish: false,
      pendingReason: FLYER_PENDING_REASON.INCOMPLETE_FIELDS,
      detail: `campos incompletos: ${incomplete.join(', ')}`,
    };
  }

  if (
    !isOnline &&
    (!venueName || /^local a confirmar$/i.test(venueName))
  ) {
    return {
      autoPublish: false,
      pendingReason: FLYER_PENDING_REASON.APPROXIMATE_OR_MISSING_LOCATION,
      detail: 'nome do local ausente ou genérico',
    };
  }

  const municipality = readMunicipalityLabel(doc);

  if (
    !geoPrecisionReliableForAutoPublish(
      geoPrecision,
      venueId,
      neighborhood,
      isOnline,
      venueName,
      municipality
    )
  ) {
    return {
      autoPublish: false,
      pendingReason: FLYER_PENDING_REASON.APPROXIMATE_OR_MISSING_LOCATION,
      detail: `geoPrecision não confiável (${geoPrecision || '—'})`,
    };
  }

  if (!isOnline) {
    const coords = doc.coordinates as { lat?: number; lng?: number } | undefined;
    const lat = coords?.lat;
    const lng = coords?.lng;
    if (lat == null || lng == null || !Number.isFinite(lat) || !Number.isFinite(lng)) {
      return {
        autoPublish: false,
        pendingReason: FLYER_PENDING_REASON.APPROXIMATE_OR_MISSING_LOCATION,
        detail: 'coordenadas ausentes',
      };
    }
    const citySlug = readCitySlugFromDocument(doc);
    if (!isMapPublishableEventCoordinate(lat, lng, citySlug)) {
      return {
        autoPublish: false,
        pendingReason: FLYER_PENDING_REASON.APPROXIMATE_OR_MISSING_LOCATION,
        detail: `coordenadas inconsistentes com ${citySlug}`,
      };
    }
  }

  return {
    autoPublish: true,
    criteriaSummary:
      'dados essenciais completos, localização confiável (exact/venue) e sem campos críticos incompletos',
  };
}

export function applyFlyerAutoPublishDecisionToDoc(
  doc: Record<string, unknown>,
  decision: FlyerAutoPublishDecision,
  hints?: FlyerExtractionHints
): void {
  if (hints?.geminiConfidence) {
    doc.flyerExtractConfidence = hints.geminiConfidence;
  }
  if (hints?.reviewReason?.trim()) {
    doc.reviewReason = hints.reviewReason.trim();
  }

  if (decision.autoPublish) {
    doc.status = 'published';
    doc.autoPublished = true;
    doc.publishSource = FLYER_PUBLISH_SOURCE_AUTO;
    delete doc.pendingReason;
    delete doc.pendingReasons;
    if (Array.isArray(doc.incompleteFields) && doc.incompleteFields.length === 0) {
      delete doc.incompleteFields;
    }
    return;
  }

  doc.status = 'pending';
  doc.autoPublished = false;
  doc.pendingReason = decision.pendingReason;
  doc.pendingReasons = [decision.pendingReason];
  if (decision.detail?.trim()) {
    const existingReview = String(doc.reviewReason || '').trim();
    doc.reviewReason = existingReview || decision.detail.trim();
  }
}