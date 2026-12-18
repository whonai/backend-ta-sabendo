import {
  eventCityKey,
  eventDateKey,
  normalizeTitleForDedup,
} from './eventIngestionMerge';
import { formatYmdInBahia, addDaysToYmd } from '../../utils/eventSchedule';
import { PUBLIC_EVENTS_TAB_HORIZON_DAYS } from './publicEventsListPagination';

const PUBLIC_STATUS_EXCLUDED = new Set([
  'pending',
  'rejected',
  'pending_location',
  'filtered_out',
  'closed',
]);

export type EventDiagnosticRow = {
  _id: string;
  id: string;
  title: string;
  status: string;
  city: string | null;
  citySlug: string | null;
  municipalityName: string | null;
  date: string | null;
  startAt: string | null;
  startTime: string | null;
  updatedAt: string | null;
  source: string | null;
  dedupeKey: string;
  flags: {
    publicStatus: boolean;
    inDateHorizon: boolean;
  };
};

export function buildEventDedupeKey(doc: Record<string, unknown>): string {
  const date = eventDateKey(doc);
  const city = eventCityKey(doc);
  const title = normalizeTitleForDedup(String(doc.title || ''));
  return [date, city, title].filter(Boolean).join('|');
}

function coerceIsoDate(value: unknown): string | null {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString();
  }
  if (typeof value === 'string' && value.trim()) {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) return parsed.toISOString();
    return value.trim();
  }
  return null;
}

export function eventPassesPublicDateHorizon(doc: Record<string, unknown>, now = new Date()): boolean {
  const today = formatYmdInBahia(now);
  const minDate = addDaysToYmd(today, -1);
  const maxDate = addDaysToYmd(today, PUBLIC_EVENTS_TAB_HORIZON_DAYS);
  const ymd = eventDateKey(doc);
  if (ymd) return ymd >= minDate && ymd <= maxDate;

  const startRaw = doc.startDate;
  if (startRaw instanceof Date && !Number.isNaN(startRaw.getTime())) {
    const minStart = new Date(`${minDate}T00:00:00-03:00`);
    const maxStart = new Date(`${maxDate}T23:59:59.999-03:00`);
    return startRaw >= minStart && startRaw <= maxStart;
  }
  return false;
}

export function mapMongoEventToDiagnosticRow(doc: Record<string, unknown>): EventDiagnosticRow {
  const status = String(doc.status || '').trim();
  const city =
    (typeof doc.city === 'string' && doc.city.trim()) ||
    (typeof doc.municipalityName === 'string' && doc.municipalityName.trim()) ||
    null;

  return {
    _id: String(doc._id ?? ''),
    id: String(doc.id ?? ''),
    title: String(doc.title ?? ''),
    status,
    city,
    citySlug: typeof doc.citySlug === 'string' ? doc.citySlug : null,
    municipalityName:
      typeof doc.municipalityName === 'string' ? doc.municipalityName : null,
    date: typeof doc.date === 'string' ? doc.date : eventDateKey(doc) || null,
    startAt: coerceIsoDate(doc.startDate),
    startTime: typeof doc.startTime === 'string' ? doc.startTime : null,
    updatedAt: coerceIsoDate(doc.updatedAt),
    source: typeof doc.source === 'string' ? doc.source : null,
    dedupeKey: buildEventDedupeKey(doc),
    flags: {
      publicStatus: status.length > 0 && !PUBLIC_STATUS_EXCLUDED.has(status),
      inDateHorizon: eventPassesPublicDateHorizon(doc),
    },
  };
}

export function buildEventTitleSearchFilter(query: string): Record<string, unknown> {
  const trimmed = query.trim();
  if (trimmed.length < 2) {
    throw new Error('Informe ao menos 2 caracteres para busca');
  }
  const escaped = trimmed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(escaped, 'i');
  return {
    $or: [
      { title: re },
      { description: re },
      { venueName: re },
      { address: re },
      { id: re },
    ],
  };
}