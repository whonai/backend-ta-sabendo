import { classifyAndNormalizeEventCategory } from '@ta-rolando/motor-sympla';
import { isValidYmd } from '../../utils/eventSchedule';
import { isAcceptableEventImageUrl } from '../../utils/eventImageUrl';

/** Chaves estáveis usadas na API (`missingFields`) e no admin. */
export const EVENT_PUBLISH_REQUIRED_FIELD_KEYS = [
  'title',
  'date',
  'startTime',
  'category',
  'venueName',
  'address',
  'municipalityIbgeId',
  'municipalityName',
  'municipalityUf',
  'imageUrl',
] as const;

export type EventPublishRequiredFieldKey = (typeof EVENT_PUBLISH_REQUIRED_FIELD_KEYS)[number];

export const EVENT_PUBLISH_FIELD_LABELS: Record<EventPublishRequiredFieldKey, string> = {
  title: 'Título',
  date: 'Data',
  startTime: 'Horário de início',
  category: 'Categoria',
  venueName: 'Nome do local',
  address: 'Endereço / referência',
  municipalityIbgeId: 'Município (IBGE)',
  municipalityName: 'Cidade',
  municipalityUf: 'UF',
  imageUrl: 'Imagem do flyer',
};

function hasMunicipality(row: Record<string, unknown>): boolean {
  const ibge = String(row.municipalityIbgeId || '').trim();
  const name = String(row.municipalityName || '').trim();
  const uf = String(row.municipalityUf || '').trim();
  if (ibge && name && uf) return true;
  const citySlug = String(row.citySlug || '').trim();
  return citySlug.length >= 3;
}

function resolveCategoryKey(row: Record<string, unknown>): string {
  const draft = { ...row };
  classifyAndNormalizeEventCategory(draft);
  return String(draft.category || '').trim();
}

/**
 * Campos indispensáveis para publicar no mapa e na listagem pública.
 * Coordenadas podem ser resolvidas em `ensureEventGeoOnPublish`; não bloqueiam a aprovação.
 */
export function listMissingEventPublishFields(
  row: Record<string, unknown>
): EventPublishRequiredFieldKey[] {
  const missing: EventPublishRequiredFieldKey[] = [];

  const title = String(row.title || '').trim();
  if (title.length < 2) missing.push('title');

  const date = String(row.date || '').trim();
  if (!isValidYmd(date)) missing.push('date');

  const startTime = String(row.startTime || '').trim();
  if (!startTime) missing.push('startTime');

  const category = resolveCategoryKey(row);
  if (!category) missing.push('category');

  const venueName = String(row.venueName || '').trim();
  const address = String(row.address || '').trim();
  const hasVenue = venueName.length >= 2;
  const hasAddress = address.length >= 4;
  if (!hasVenue) missing.push('venueName');
  if (!hasAddress) missing.push('address');
  if (!hasVenue && !hasAddress) {
    /* ambos já listados */
  }

  if (!hasMunicipality(row)) {
    missing.push('municipalityIbgeId');
    missing.push('municipalityName');
    missing.push('municipalityUf');
  }

  const imageUrl = String(row.imageUrl || '').trim();
  if (!isAcceptableEventImageUrl(imageUrl, row)) {
    missing.push('imageUrl');
  }

  return [...new Set(missing)];
}

export function formatMissingEventPublishMessage(
  fields: EventPublishRequiredFieldKey[]
): string {
  if (fields.length === 0) return '';
  const labels = fields.map((key) => EVENT_PUBLISH_FIELD_LABELS[key] ?? key);
  return `Preencha os campos obrigatórios: ${labels.join(', ')}.`;
}

export function assertEventPublishable(row: Record<string, unknown>): void {
  const missing = listMissingEventPublishFields(row);
  if (missing.length === 0) return;
  const err = new Error(formatMissingEventPublishMessage(missing));
  (err as Error & { code?: string; missingFields?: string[] }).code =
    'event_publish_validation_failed';
  (err as Error & { missingFields?: string[] }).missingFields = [...missing];
  throw err;
}