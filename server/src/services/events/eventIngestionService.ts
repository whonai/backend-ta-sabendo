import DeletedEventModel from '../../models/deletedEvent';
import EventModel from '../../models/event';
import { buildDeletedEventFilter, isBlockedByDeletion } from './deletedEvents';
import { invalidatePublicEventsListCache } from './publicEventsListCache';
import {
  EVENT_INGEST_CANDIDATE_QUERY_LIMIT,
  EVENT_INGEST_LOG_PREFIX,
  buildEventFuzzyFilter,
  buildEventIdentityFilter,
  buildInsertDocument,
  eventCityKey,
  eventDateKey,
  isAutomaticEventSource,
  mergeEventRecords,
  matchExistingEvent,
  readEventSources,
  type EventMatchReason,
} from './eventIngestionMerge';
import {
  eventIngestTitleNoiseReason,
  shouldBypassEventIngestNoiseFilter,
} from './eventIngestNoiseFilter';
import { normalizeEventPayload } from './normalizeEventPayload';
import {
  logEventNormalizationCorrections,
  type EventNormalizationCorrection,
} from '../../utils/eventNormalizationAudit';

export type EventIngestAction = 'insert' | 'merge' | 'merge_protected' | 'skip';

export type UpsertEventWithEnrichmentResult = {
  action: EventIngestAction;
  eventId: string;
  sources: string[];
  matchedBy?: EventMatchReason;
  /** Só quando action = 'skip'. */
  skipReason?: 'noise' | 'deleted';
};

export type UpsertEventWithEnrichmentOptions = {
  store?: EventIngestionStore;
  /** Campos legados removidos só quando o documento final não os preenche. */
  unset?: Record<string, ''>;
  /** Edição de um id conhecido: não procura outro evento parecido. */
  bindToId?: boolean;
  /** O payload é o estado desejado (admin). Campos presentes vencem. */
  authoritative?: boolean;
  /** Impede que crons automáticas sobrescrevam o conteúdo. */
  manualOverride?: boolean;
  /** Curadoria humana: coletores só atualizam lastSeenAt e sources. */
  manuallyEdited?: boolean;
  /** Só casa por id ou source+externalId (quarentena / filtered_out). */
  identityOnly?: boolean;
  /** Publicação curada: não mescla por título/local/horário de outro documento. */
  skipFuzzyDedup?: boolean;
  /** Uma pessoa enviou o evento: pode recriar o que um admin apagou. */
  manualPublish?: boolean;
};

export type EventIngestionStore = {
  findCandidates(filter: Record<string, unknown>): Promise<Record<string, unknown>[]>;
  write(id: string, doc: Record<string, unknown>, unset?: Record<string, ''>): Promise<void>;
  findDeletedRecords(filter: Record<string, unknown>): Promise<Record<string, unknown>[]>;
};

type MongoIngestionCollection = {
  find(filter: Record<string, unknown>): {
    limit(n: number): { toArray(): Promise<Record<string, unknown>[]> };
  };
  updateOne(
    filter: Record<string, unknown>,
    update: Record<string, unknown>,
    options?: { upsert?: boolean }
  ): Promise<unknown>;
};

type MongoDeletedEventsCollection = {
  find(filter: Record<string, unknown>): { toArray(): Promise<Record<string, unknown>[]> };
};

const mongooseEventIngestionStore: EventIngestionStore = {
  async findCandidates(filter) {
    const rows = await EventModel.find(filter).limit(EVENT_INGEST_CANDIDATE_QUERY_LIMIT).lean();
    return rows as Record<string, unknown>[];
  },
  async write(id, doc, unset) {
    const update: Record<string, unknown> = { $set: doc };
    if (unset && Object.keys(unset).length > 0) update.$unset = unset;
    await EventModel.updateOne({ id }, update, { upsert: true });
  },
  async findDeletedRecords(filter) {
    const rows = await DeletedEventModel.find(filter).lean();
    return rows as unknown as Record<string, unknown>[];
  },
};

export function createMongoCollectionEventStore(
  collection: MongoIngestionCollection,
  deletedEvents: MongoDeletedEventsCollection
): EventIngestionStore {
  return {
    async findDeletedRecords(filter) {
      return deletedEvents.find(filter).toArray();
    },
    async findCandidates(filter) {
      return collection.find(filter).limit(EVENT_INGEST_CANDIDATE_QUERY_LIMIT).toArray();
    },
    async write(id, doc, unset) {
      const update: Record<string, unknown> = { $set: doc };
      if (unset && Object.keys(unset).length > 0) update.$unset = unset;
      await collection.updateOne({ id }, update, { upsert: true });
    },
  };
}

/**
 * Única porta de persistência de eventos: deduplica por data+cidade
 * (URL, título ou local/horário) e mescla campo a campo.
 */
export async function upsertEventWithEnrichment(
  payload: Record<string, unknown>,
  options: UpsertEventWithEnrichmentOptions = {}
): Promise<UpsertEventWithEnrichmentResult> {
  const store = options.store ?? mongooseEventIngestionStore;
  const incoming = { ...payload };
  const source = String(incoming.source || 'unknown').trim() || 'unknown';
  incoming.source = source;
  const identityOnly =
    options.identityOnly === true || String(incoming.status || '') === 'filtered_out';

  if (
    isAutomaticEventSource(source) &&
    options.authoritative !== true &&
    options.manualOverride !== true &&
    options.manuallyEdited !== true
  ) {
    const corrections: EventNormalizationCorrection[] = [];
    const fallbackCitySlug = String(incoming.citySlug || '').trim();
    const normalized = normalizeEventPayload(incoming, {
      fallbackCitySlug: fallbackCitySlug || undefined,
      preserveCuratorialStatus: true,
      corrections,
    });
    Object.assign(incoming, normalized);
    logEventNormalizationCorrections(incoming, corrections);
  }

  if (!shouldBypassEventIngestNoiseFilter(source, options)) {
    const noiseReason = eventIngestTitleNoiseReason(String(incoming.title || ''));
    if (noiseReason) {
      const title = String(incoming.title || '').trim();
      console.info(
        `${EVENT_INGEST_LOG_PREFIX} skip noise title="${title}" reason=${noiseReason} source=${source}`
      );
      return { action: 'skip', eventId: '', sources: [], skipReason: 'noise' };
    }
  }

  const candidates = await loadCandidates(store, incoming, {
    bindToId: options.bindToId,
    identityOnly: identityOnly || options.skipFuzzyDedup === true,
  });
  const match = matchExistingEvent(incoming, candidates, {
    bindToId: options.bindToId,
    identityOnly,
  });

  if (!match) {
    if (!options.manualPublish && (await wasDeleted(store, incoming))) {
      console.info(
        `${EVENT_INGEST_LOG_PREFIX} skip deleted title="${String(incoming.title || '').trim()}" source=${source} date=${eventDateKey(incoming) || '-'}`
      );
      return { action: 'skip', eventId: '', sources: [], skipReason: 'deleted' };
    }
    const doc = buildInsertDocument(incoming, {
      manualOverride: options.manualOverride,
      manuallyEdited: options.manuallyEdited,
    });
    const id = String(doc.id);
    await store.write(id, doc, unsetExceptPresent(options.unset, doc));
    invalidatePublicEventsListCache();
    logIngest('insert', id, source, doc);
    return { action: 'insert', eventId: id, sources: readEventSources(doc) };
  }

  if (
    isAutomaticEventSource(source) &&
    match.doc.manuallyEdited !== true &&
    !options.authoritative
  ) {
    incoming.lastSeenAt = new Date().toISOString();
  }

  const merged = mergeEventRecords(match.doc, incoming, {
    authoritative: options.authoritative,
    manualOverride: options.manualOverride,
    manuallyEdited: options.manuallyEdited,
  });
  const id = String(merged.doc.id || match.doc.id || incoming.id || '');
  if (!id) throw new Error('Evento mesclado sem id');
  merged.doc.id = id;
  await store.write(id, merged.doc, unsetExceptPresent(options.unset, merged.doc));
  invalidatePublicEventsListCache();
  logIngest(merged.action, id, source, merged.doc, match.reason);
  return {
    action: merged.action,
    eventId: id,
    sources: readEventSources(merged.doc),
    matchedBy: match.reason,
  };
}

async function wasDeleted(
  store: EventIngestionStore,
  incoming: Record<string, unknown>
): Promise<boolean> {
  const filter = buildDeletedEventFilter(incoming);
  if (!filter) return false;
  return isBlockedByDeletion(incoming, await store.findDeletedRecords(filter));
}

async function loadCandidates(
  store: EventIngestionStore,
  incoming: Record<string, unknown>,
  options: { bindToId?: boolean; identityOnly?: boolean }
): Promise<Record<string, unknown>[]> {
  const identityFilter = buildEventIdentityFilter(incoming, { bindToId: options.bindToId });
  const fuzzyFilter =
    options.bindToId || options.identityOnly ? null : buildEventFuzzyFilter(incoming);
  const batches = await Promise.all([
    identityFilter ? store.findCandidates(identityFilter) : Promise.resolve([]),
    fuzzyFilter ? store.findCandidates(fuzzyFilter) : Promise.resolve([]),
  ]);
  const byKey = new Map<string, Record<string, unknown>>();
  for (const row of batches.flat()) {
    const key = String(row.id || row._id || '');
    if (!key || byKey.has(key)) continue;
    byKey.set(key, row);
  }
  return [...byKey.values()];
}

function unsetExceptPresent(
  unset: Record<string, ''> | undefined,
  doc: Record<string, unknown>
): Record<string, ''> | undefined {
  if (!unset) return undefined;
  const next = { ...unset };
  for (const key of Object.keys(doc)) delete next[key];
  return Object.keys(next).length > 0 ? next : undefined;
}

function logIngest(
  action: EventIngestAction,
  id: string,
  source: string,
  doc: Record<string, unknown>,
  matchedBy?: EventMatchReason
): void {
  const date = eventDateKey(doc) || '-';
  const city = eventCityKey(doc) || '-';
  const sources = readEventSources(doc).join(',') || source;
  const match = matchedBy ? ` matchedBy=${matchedBy}` : '';
  console.info(
    `${EVENT_INGEST_LOG_PREFIX} ${action} id=${id} incoming=${source}${match} sources=${sources} date=${date} city=${city}`
  );
}
