import { classifyAndNormalizeEventCategory } from '@ta-rolando/motor-sympla';
import EventModel from '../../models/event';
import { toAppEvent } from '../../mappers';
import { ensureEventGeoOnPublish } from '../geo/ensureEventGeoOnPublish';
import { findExactContentDuplicate } from '../../utils/eventContentDuplicate';
import {
  parseTextPublishJsonItems,
  TextPublishParseError,
} from './adminTextEventPublishParse';

export { parseTextPublishJsonItems, stripMarkdownJsonFence, TextPublishParseError } from './adminTextEventPublishParse';
import { isValidYmd, normalizeHm, dayDiffYmd, formatYmdInBahia } from '../../utils/eventSchedule';
import { normalizeEventPayload } from './normalizeEventPayload';
import { invalidatePublicEventsListCache } from './publicEventsListCache';
import { upsertEventWithEnrichment } from './eventIngestionService';
import { notifyOnPublishTransition } from '../eventPublish';
import { upsertValidatedVenueLocationFromPublishedEvent } from '../geo/flyerValidatedLocationService';
import {
  EVENT_PUBLISH_FIELD_LABELS,
  formatMissingEventPublishMessage,
  listMissingEventPublishFields,
} from './validateEventForPublish';
import {
  flyerIaMongoUpsert,
} from './flyerIaEventsCollectionDoc';
import {
  prepareFlyerPersistDoc,
  type FlyerPersistBody,
} from './flyerIaPersistService';
import { FlyerAlreadyRegisteredError } from '../../utils/flyerAlreadyRegistered';
import { normalizeEventArtistsFromValues } from '../../utils/normalizeEventArtists';

export type TextPublishValidationIssue = {
  eventIndex: number;
  fields: string[];
  message: string;
};

export type TextPublishBatchResult = {
  count: number;
  events: ReturnType<typeof toAppEvent>[];
};

const TEXT_PUBLISH_SOURCE = 'admin_text_gemini';

export class TextPublishValidationError extends Error {
  readonly code = 'text_publish_validation_failed';
  readonly issues: TextPublishValidationIssue[];

  constructor(issues: TextPublishValidationIssue[]) {
    const summary = issues
      .map((issue) => `Evento #${issue.eventIndex}: ${issue.message}`)
      .join(' · ');
    super(summary);
    this.name = 'TextPublishValidationError';
    this.issues = issues;
  }
}

function readString(row: Record<string, unknown>, key: string): string {
  const v = row[key];
  if (v == null) return '';
  return String(v).trim();
}

function readOptionalString(row: Record<string, unknown>, key: string): string | undefined {
  const s = readString(row, key);
  return s || undefined;
}

function readOptionalNumber(row: Record<string, unknown>, key: string): number | null | undefined {
  const v = row[key];
  if (v == null || v === '') return undefined;
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  const n = Number(String(v).replace(',', '.'));
  return Number.isFinite(n) ? n : undefined;
}

function readArtists(row: Record<string, unknown>): string[] | undefined {
  const v = row.artists;
  if (v == null) return undefined;
  const artists = normalizeEventArtistsFromValues(v);
  return artists ?? undefined;
}

function validateRawItemShape(
  row: Record<string, unknown>,
  eventIndex: number
): TextPublishValidationIssue[] {
  const issues: TextPublishValidationIssue[] = [];
  const push = (field: string, message: string) => {
    issues.push({ eventIndex, fields: [field], message });
  };

  const title = readString(row, 'title');
  if (title.length < 2) push('title', 'Título obrigatório (mín. 2 caracteres).');

  const date = readString(row, 'date');
  if (!isValidYmd(date)) push('date', 'Data em formato YYYY-MM-DD.');

  const startTimeRaw = readString(row, 'startTime');
  const startTime = startTimeRaw ? normalizeHm(startTimeRaw) : '';
  if (!startTime) push('startTime', 'Horário de início (HH:MM ou H:MM).');

  const categoryDraft: Record<string, unknown> = { category: readString(row, 'category') };
  classifyAndNormalizeEventCategory(categoryDraft);
  if (!String(categoryDraft.category || '').trim()) {
    push(
      'category',
      'Categoria inválida (shows, bailes, cultura_rua, barzinho, cultura, esporte, infantil, espiritualidade, palestras, gastronomia).'
    );
  }

  const venueName = readString(row, 'venueName');
  if (venueName.length < 2 && !readString(row, 'venueId')) {
    push('venueName', 'Nome do local (mín. 2 caracteres) ou venueId.');
  }

  const address = readString(row, 'address') || readString(row, 'suggestedAddress');
  if (address.length < 4) push('address', 'Endereço ou suggestedAddress (mín. 4 caracteres).');

  const ibge = readString(row, 'municipalityIbgeId');
  const muniName = readString(row, 'municipalityName') || readString(row, 'city');
  const muniUf = readString(row, 'municipalityUf') || readString(row, 'state');
  if (!(ibge && muniName && muniUf.length >= 2)) {
    issues.push({
      eventIndex,
      fields: ['municipalityIbgeId', 'municipalityName', 'municipalityUf', 'city', 'state'],
      message: 'Município: municipalityIbgeId + municipalityName + municipalityUf (ou city + state).',
    });
  }

  if (row.endTime != null && readString(row, 'endTime')) {
    const end = normalizeHm(readString(row, 'endTime'));
    if (!end) push('endTime', 'endTime inválido — use HH:MM.');
  }

  if (row.lat != null && readOptionalNumber(row, 'lat') == null) {
    push('lat', 'lat deve ser número.');
  }
  if (row.lng != null && readOptionalNumber(row, 'lng') == null) {
    push('lng', 'lng deve ser número.');
  }

  return issues;
}

export function mapTextPublishRowToFlyerBody(row: Record<string, unknown>): FlyerPersistBody {
  const municipalityName = readString(row, 'municipalityName') || readString(row, 'city');
  const municipalityUf = (readString(row, 'municipalityUf') || readString(row, 'state'))
    .toUpperCase()
    .slice(0, 2);
  const categoryDraft: Record<string, unknown> = {
    category: readString(row, 'category') || 'shows',
  };
  classifyAndNormalizeEventCategory(categoryDraft);

  const priceRaw = readString(row, 'price');
  let isFree = row.isFree === true;
  if (!isFree && /^gr[aá]tis$/i.test(priceRaw)) isFree = true;

  return {
    title: readString(row, 'title'),
    description: readOptionalString(row, 'description'),
    artists: readArtists(row),
    category: String(categoryDraft.category || 'shows'),
    date: readString(row, 'date'),
    startTime: normalizeHm(readString(row, 'startTime') || '20:00'),
    venueName: readString(row, 'venueName') || 'Local a confirmar',
    venueId: readOptionalString(row, 'venueId'),
    neighborhood: readOptionalString(row, 'neighborhood'),
    city: municipalityName || 'Feira de Santana',
    state: municipalityUf || 'BA',
    municipalityIbgeId: readOptionalString(row, 'municipalityIbgeId'),
    municipalityName: municipalityName || undefined,
    municipalityUf: municipalityUf || undefined,
    suggestedAddress: readOptionalString(row, 'suggestedAddress'),
    address: readOptionalString(row, 'address'),
    price: priceRaw || undefined,
    isFree,
    isOnline: row.isOnline === true,
    lat: readOptionalNumber(row, 'lat'),
    lng: readOptionalNumber(row, 'lng'),
    geoPrecision: readOptionalString(row, 'geoPrecision') as FlyerPersistBody['geoPrecision'],
    imageUrl: readOptionalString(row, 'imageUrl'),
    externalLink: readOptionalString(row, 'externalLink'),
    publishNow: true,
    source: TEXT_PUBLISH_SOURCE,
    publishSource: TEXT_PUBLISH_SOURCE,
    incompleteFields: Array.isArray(row.incompleteFields)
      ? row.incompleteFields.map((x) => String(x).trim()).filter(Boolean)
      : undefined,
  };
}

async function buildPreparedDoc(body: FlyerPersistBody): Promise<Record<string, unknown>> {
  const { doc } = await prepareFlyerPersistDoc({
    ...body,
    publishNow: true,
    source: TEXT_PUBLISH_SOURCE,
    publishSource: TEXT_PUBLISH_SOURCE,
  });
  return doc;
}

export async function validateTextPublishItems(
  items: Record<string, unknown>[]
): Promise<TextPublishValidationIssue[]> {
  const issues: TextPublishValidationIssue[] = [];
  const todayYmd = formatYmdInBahia(new Date());

  for (let i = 0; i < items.length; i += 1) {
    const eventIndex = i + 1;
    const shapeIssues = validateRawItemShape(items[i]!, eventIndex);
    issues.push(...shapeIssues);
    if (shapeIssues.length > 0) continue;

    const body = mapTextPublishRowToFlyerBody(items[i]!);
    const eventDate = body.date.trim();
    if (isValidYmd(eventDate) && dayDiffYmd(todayYmd, eventDate) < 0) {
      issues.push({
        eventIndex,
        fields: ['date'],
        message: 'Data no passado — ajuste antes de publicar.',
      });
      continue;
    }

    try {
      const doc = await buildPreparedDoc(body);
      const missing = listMissingEventPublishFields(doc);
      if (missing.length > 0) {
        const labels = missing.map((k) => EVENT_PUBLISH_FIELD_LABELS[k] ?? k);
        issues.push({
          eventIndex,
          fields: [...missing],
          message: formatMissingEventPublishMessage(missing) || labels.join(', '),
        });
      }
    } catch (err: unknown) {
      issues.push({
        eventIndex,
        fields: ['_persist'],
        message: err instanceof Error ? err.message : 'Não foi possível validar este evento.',
      });
    }
  }

  return issues;
}

async function publishOneTextEvent(body: FlyerPersistBody): Promise<ReturnType<typeof toAppEvent>> {
  const { doc: prepared } = await prepareFlyerPersistDoc({
    ...body,
    publishNow: true,
    source: TEXT_PUBLISH_SOURCE,
    publishSource: TEXT_PUBLISH_SOURCE,
  });

  const missing = listMissingEventPublishFields(prepared);
  if (missing.length > 0) {
    const err = new Error(formatMissingEventPublishMessage(missing));
    (err as Error & { missingFields?: string[] }).missingFields = missing;
    throw err;
  }

  const { doc: withGeo } = await ensureEventGeoOnPublish(prepared);
  const normalized = normalizeEventPayload(
    { ...withGeo, status: 'published' },
    { preserveCuratorialStatus: false }
  );
  normalized.status = 'published';

  const dup = await findExactContentDuplicate({ candidate: normalized });
  if (dup.isDuplicate) {
    const err = new FlyerAlreadyRegisteredError('published', dup.existingEventId ?? 'unknown');
    throw err;
  }

  const upsert = flyerIaMongoUpsert(normalized);
  normalized.manuallyEdited = true;
  const savedResult = await upsertEventWithEnrichment(normalized, {
    unset: upsert.$unset,
    manualOverride: true,
    manuallyEdited: true,
    skipFuzzyDedup: true,
  });
  const saved = await EventModel.findOne({ id: savedResult.eventId }).lean();
  const savedRow = (saved || normalized) as Record<string, unknown>;
  await upsertValidatedVenueLocationFromPublishedEvent(savedRow);
  notifyOnPublishTransition(undefined, savedRow);
  return {
    ...toAppEvent(savedRow),
    status: 'published' as const,
  };
}

export async function publishTextEventsFromJson(jsonText: string): Promise<TextPublishBatchResult> {
  const items = parseTextPublishJsonItems(jsonText);
  const validationIssues = await validateTextPublishItems(items);
  if (validationIssues.length > 0) {
    throw new TextPublishValidationError(validationIssues);
  }

  const published: ReturnType<typeof toAppEvent>[] = [];
  for (let i = 0; i < items.length; i += 1) {
    const body = mapTextPublishRowToFlyerBody(items[i]!);
    try {
      const ev = await publishOneTextEvent(body);
      published.push(ev);
    } catch (err: unknown) {
      if (err instanceof FlyerAlreadyRegisteredError) {
        throw new TextPublishValidationError([
          {
            eventIndex: i + 1,
            fields: ['_duplicate'],
            message: `Conteúdo duplicado (já existe: ${err.existingEventId}).`,
          },
        ]);
      }
      const message = err instanceof Error ? err.message : 'Falha ao publicar';
      throw new TextPublishValidationError([
        {
          eventIndex: i + 1,
          fields: ['_publish'],
          message,
        },
      ]);
    }
  }

  invalidatePublicEventsListCache();
  return { count: published.length, events: published };
}

export const TEXT_PUBLISH_GEMINI_CONTRACT_HINT = {
  required: [
    'title (string, min 2)',
    'date (YYYY-MM-DD)',
    'startTime (HH:MM)',
    'category (shows | bailes | cultura_rua | barzinho | cultura | esporte | infantil | espiritualidade | palestras | gastronomia)',
    'venueName (string)',
    'address ou suggestedAddress (string)',
    'municipalityIbgeId + municipalityName + municipalityUf (ou city + state)',
    'imageUrl (https:// ou data:image/...;base64,...)',
  ],
  optional: [
    'description',
    'artists (string[])',
    'neighborhood',
    'endTime (HH:MM)',
    'price (string)',
    'isFree (boolean)',
    'externalLink',
    'venueId',
    'lat/lng',
    'isOnline',
  ],
} as const;