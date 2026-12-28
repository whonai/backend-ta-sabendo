import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import EventModel from '../models/event';
import VenueModel from '../models/venue';
import { toAppEvent } from '../mappers';
import { EventCategory, ReputationLevel } from '../types';
import { ensureEventScheduleFields, formatYmdInBahia } from '../utils/eventSchedule';
import { resolveEventGeoZeroLoss } from '../services/geo/eventGeoResolution';
import type { EventGeoStatus } from '../services/geo/eventGeoTypes';
import { ensureMunicipalityOnRecord } from '../services/geo/municipalityResolver';
import { normalizeEventPayload } from '../services/events/normalizeEventPayload';
import { findExactContentDuplicate } from '../utils/eventContentDuplicate';
import { invalidatePublicEventsListCache } from '../services/events/publicEventsListCache';
import { upsertEventWithEnrichment } from '../services/events/eventIngestionService';
import { notifyOnPublishTransition } from '../services/eventPublish';
import type { GeoPrecision } from '../services/geo/ingestGeoValidation';

const router = Router();

const DEFAULT_IMAGE =
  'https://images.unsplash.com/photo-1514525253161-7a46d19cd819?auto=format&fit=crop&w=800&q=80';

const DEFAULT_CREATOR = {
  id: 'usr_community',
  name: 'Comunidade Tá Rolando',
  reputationLevel: 'Colaborador' as ReputationLevel,
  trustworthinessScore: 85,
};

const CATEGORY_VALUES: EventCategory[] = [
  'shows',
  'barzinho',
  'cultura',
  'esporte',
  'infantil',
  'espiritualidade',
  'palestras',
];

export type AdminPublishMapEventBody = {
  title?: string;
  description?: string;
  category?: string;
  date?: string;
  startTime?: string;
  endTime?: string;
  venueName?: string;
  neighborhood?: string;
  suggestedAddress?: string;
  municipalityIbgeId?: string;
  municipalityName?: string;
  municipalityUf?: string;
  price?: string;
  externalLink?: string;
  imageUrl?: string;
  isOnline?: boolean;
  venueId?: string;
  lat?: number | null;
  lng?: number | null;
};

function parseCategory(raw: string | undefined): EventCategory {
  const cat = (raw || 'shows').trim() as EventCategory;
  return CATEGORY_VALUES.includes(cat) ? cat : 'shows';
}

function hasFinitePin(lat?: number | null, lng?: number | null): boolean {
  return (
    lat != null &&
    lng != null &&
    Number.isFinite(lat) &&
    Number.isFinite(lng)
  );
}

async function resolveGeoForPublish(body: AdminPublishMapEventBody): Promise<{
  lat: number | null;
  lng: number | null;
  geoPrecision: GeoPrecision;
  geoStatus: EventGeoStatus;
  address: string;
  location: { type: 'Point'; coordinates: [number, number] } | null;
}> {
  const city = (body.municipalityName || '').trim();
  const state = (body.municipalityUf || '').trim().toUpperCase().slice(0, 2);
  const venueName = (body.venueName || '').trim() || 'Local a confirmar';
  const neighborhood = (body.neighborhood || '').trim();
  const suggestedAddress = (body.suggestedAddress || '').trim();

  if (hasFinitePin(body.lat, body.lng)) {
    const lat = body.lat!;
    const lng = body.lng!;
    const address =
      suggestedAddress ||
      [venueName, neighborhood, city, state].filter(Boolean).join(', ');
    return {
      lat,
      lng,
      geoPrecision: 'exact',
      geoStatus: 'verified',
      address,
      location: { type: 'Point', coordinates: [lng, lat] },
    };
  }

  const resolution = await resolveEventGeoZeroLoss({
    suggestedAddress,
    venueName,
    neighborhood,
    city,
    state,
    enableWebSearchVenueFallback: true,
  });

  return {
    lat: resolution.lat,
    lng: resolution.lng,
    geoPrecision: resolution.geoPrecision,
    geoStatus: resolution.geoStatus,
    address: suggestedAddress || resolution.resolvedAddress,
    location:
      resolution.mapPinVisible && resolution.lat != null && resolution.lng != null
        ? { type: 'Point', coordinates: [resolution.lng, resolution.lat] }
        : null,
  };
}

router.post('/events/geocode-map', async (req, res) => {
  const body = req.body as AdminPublishMapEventBody;
  if (body.isOnline) {
    return res.json({
      isOnline: true,
      lat: null,
      lng: null,
      geoPrecision: null,
      resolvedAddress: '',
    });
  }

  const municipalityName = (body.municipalityName || '').trim();
  const municipalityUf = (body.municipalityUf || '').trim();
  if (!municipalityName || !municipalityUf) {
    return res.status(400).json({ message: 'Informe cidade (município) e UF.' });
  }
  if (!(body.venueName || '').trim() && !(body.suggestedAddress || '').trim()) {
    return res.status(400).json({
      message: 'Informe o nome do local ou um endereço/referência para geocodificar.',
    });
  }

  try {
    const geo = await resolveGeoForPublish(body);
    res.json({
      isOnline: false,
      lat: geo.lat,
      lng: geo.lng,
      geoPrecision: geo.geoPrecision,
      geoStatus: geo.geoStatus,
      resolvedAddress: geo.address,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Falha ao geocodificar';
    res.json({
      isOnline: false,
      lat: null,
      lng: null,
      geoPrecision: 'pending',
      geoStatus: 'needs_review',
      resolvedAddress: message,
    });
  }
});

router.post('/events/publish-map', async (req, res) => {
  try {
    const body = req.body as AdminPublishMapEventBody;
    const title = (body.title || '').trim();
    if (title.length < 2) {
      return res.status(400).json({ message: 'Título obrigatório (mín. 2 caracteres).' });
    }

    const municipalityIbgeId = (body.municipalityIbgeId || '').trim();
    const municipalityName = (body.municipalityName || '').trim();
    const municipalityUf = (body.municipalityUf || '').trim().toUpperCase().slice(0, 2);
    if (!municipalityIbgeId || !municipalityName || !municipalityUf) {
      return res.status(400).json({ message: 'Selecione o município do evento.' });
    }

    const isOnline = Boolean(body.isOnline);
    const venueId = (body.venueId || '').trim();
    let venueDoc: Record<string, unknown> | null = null;

    if (venueId) {
      venueDoc = (await VenueModel.findOne({ id: venueId }).lean()) as Record<
        string,
        unknown
      > | null;
      if (!venueDoc) {
        return res.status(400).json({ message: 'Estabelecimento (venueId) não encontrado.' });
      }
    }

    if (!isOnline && !(body.venueName || '').trim() && !venueDoc) {
      return res.status(400).json({ message: 'Informe o nome do local ou escolha um estabelecimento.' });
    }

    const venueName =
      (body.venueName || '').trim() ||
      (venueDoc ? String(venueDoc.name || '') : '') ||
      'Local a confirmar';

    const now = new Date();
    const schedule = ensureEventScheduleFields(
      {
        date: body.date || formatYmdInBahia(now),
        dayLabel: '',
        startTime: body.startTime || '20:00',
        endTime: body.endTime || '',
      },
      now
    );

    const id = uuidv4();
    const nowIso = now.toISOString();

    let lat: number | undefined;
    let lng: number | undefined;
    let address = (body.suggestedAddress || '').trim();
    let geoPrecision: GeoPrecision | undefined;
    let geoStatus: EventGeoStatus | undefined;
    let location: { type: 'Point'; coordinates: [number, number] } | undefined;

    if (!isOnline) {
      const venueCoords = venueDoc?.coordinates as { lat?: number; lng?: number } | undefined;
      if (!hasFinitePin(body.lat, body.lng) && hasFinitePin(venueCoords?.lat, venueCoords?.lng)) {
        body.lat = venueCoords!.lat;
        body.lng = venueCoords!.lng;
      }
      const geo = await resolveGeoForPublish({ ...body, venueName });
      lat = geo.lat ?? undefined;
      lng = geo.lng ?? undefined;
      address = geo.address;
      geoPrecision = geo.geoPrecision;
      geoStatus = geo.geoStatus;
      location = geo.location ?? undefined;
    } else {
      address = 'Evento online';
    }

    const neighborhood =
      (body.neighborhood || '').trim() ||
      (venueDoc ? String(venueDoc.neighborhood || '') : '') ||
      'Centro';

    const doc: Record<string, unknown> = {
      id,
      title,
      description: (body.description || '').trim() || `Rolê publicado pela curadoria em ${venueName}.`,
      category: parseCategory(body.category),
      venueName,
      neighborhood,
      address: address || `${municipalityName}, ${municipalityUf}`,
      date: schedule.date,
      dayLabel: schedule.dayLabel,
      startTime: schedule.startTime,
      endTime: schedule.endTime,
      price: (body.price || '').trim() || 'Gratuito',
      imageUrl: (body.imageUrl || '').trim() || DEFAULT_IMAGE,
      externalLink: (body.externalLink || '').trim() || undefined,
      interestedCount: 0,
      goingCount: 0,
      currentAttendees: 0,
      status: 'published',
      origin: 'platform',
      reliabilityScore: 99,
      confirmationsCount: 0,
      disputesCount: 0,
      evidenceCount: 0,
      municipalityIbgeId,
      municipalityName,
      municipalityUf,
      createdBy: DEFAULT_CREATOR,
      createdAt: nowIso,
      updatedAt: nowIso,
      source: 'curator_map',
      ...(venueId ? { venueId } : {}),
      ...(isOnline ? { isOnline: true } : {}),
      ...(geoStatus ? { geoStatus } : {}),
      ...(lat != null && lng != null
        ? {
            coordinates: { lat, lng },
            location,
            ...(geoPrecision ? { geoPrecision } : {}),
          }
        : {}),
    };

    ensureMunicipalityOnRecord(doc, venueDoc);
    const normalized = normalizeEventPayload(doc, { preserveCuratorialStatus: false });
    normalized.status = 'published';

    const dup = await findExactContentDuplicate({ candidate: normalized });
    if (dup.isDuplicate) {
      return res.status(409).json({
        code: 'duplicate_event_publish',
        message: 'Já existe evento com o mesmo conteúdo publicado ou na fila.',
        existingEventId: dup.existingEventId,
      });
    }

    normalized.manuallyEdited = true;
    const savedResult = await upsertEventWithEnrichment(normalized, {
      manualOverride: true,
      manuallyEdited: true,
      skipFuzzyDedup: true,
      manualPublish: true,
    });
    invalidatePublicEventsListCache();
    const saved = await EventModel.findOne({ id: savedResult.eventId }).lean();
    notifyOnPublishTransition(undefined, saved as Record<string, unknown>);

    res.status(201).json({
      ...toAppEvent((saved || normalized) as Record<string, unknown>),
      status: 'published' as const,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Falha ao publicar no mapa';
    res.status(500).json({ message, code: 'publish_map_failed' });
  }
});

export default router;