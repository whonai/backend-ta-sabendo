import EventModel from '../../models/event';
import { eventContentKey, normalizeKeyText, sameEventContentKey } from './eventContentKey';
import type { FlyerPersistBody } from './flyerIaPersistService';

/** Pin que o geocode devolve quando não achou o lugar. */
const WEAK_GEO_PRECISIONS = ['city_center', 'pending'];

/**
 * Evento que o JSON reenviado deve atualizar: mesma chave de título, data, horário e local.
 * Entre vários, o publicado e depois o mais antigo.
 */
export async function findTextPublishTarget(
  candidate: Record<string, unknown>
): Promise<Record<string, unknown> | null> {
  const key = eventContentKey(candidate);
  const rows = (await EventModel.find({ date: key.date })
    .select({ imageUrl: 0 })
    .lean()) as Record<string, unknown>[];
  const rank = (row: Record<string, unknown>) =>
    `${row.status === 'published' ? 0 : 1}|${String(row.createdAt || '')}`;
  const [target] = rows
    .filter((row) => sameEventContentKey(key, eventContentKey(row)))
    .sort((a, b) => rank(a).localeCompare(rank(b)));
  return target ?? null;
}

/**
 * Payload para atualizar um evento existente. Só o que veio no JSON sobrescreve:
 * identidade é preservada e valores padrão ou derivados não apagam o que já existe.
 */
export function buildTextPublishUpdate(
  prepared: Record<string, unknown>,
  existing: Record<string, unknown>,
  body: FlyerPersistBody
): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    ...prepared,
    id: existing.id,
    source: existing.source || prepared.source,
  };
  const drop = (...keys: string[]) => keys.forEach((key) => delete payload[key]);

  drop('externalId', 'createdAt');
  if (existing.expiresAt) drop('expiresAt');
  if (!body.externalLink) drop('externalLink');
  if (!body.description) drop('description');
  if (!body.artists) drop('artists');
  if (!body.price && !body.isFree) drop('price', 'isFree');
  if (!eventContentKey({ venueName: body.venueName }).venueName) drop('venueName');

  // `lat/lng` sem precisão é geocodificado de novo: pin fraco nunca substitui o que existe.
  if (existing.coordinates) {
    const sentPin = body.lat != null && body.lng != null;
    const sameAddress = normalizeKeyText(existing.address) === normalizeKeyText(payload.address);
    const weakPin =
      !payload.coordinates || WEAK_GEO_PRECISIONS.includes(String(payload.geoPrecision));
    if (weakPin || (!sentPin && sameAddress)) {
      drop('coordinates', 'location', 'geoPrecision', 'geoStatus', 'addressRaw');
    }
  }
  return payload;
}
