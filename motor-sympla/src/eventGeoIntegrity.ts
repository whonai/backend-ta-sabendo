/**
 * Invariante: documentos com coordenadas válidas SEMPRE têm `location` GeoJSON
 * (necessário para $geoWithin / índice 2dsphere). Só `coordinates` quebra busca por GPS.
 */
export type EventGeoPoint = { lat: number; lng: number };

export function readEventGeoPoint(doc: Record<string, unknown>): EventGeoPoint | null {
  const loc = doc.location as { type?: string; coordinates?: [number, number] } | undefined;
  if (loc?.type === 'Point' && Array.isArray(loc.coordinates) && loc.coordinates.length >= 2) {
    const lng = Number(loc.coordinates[0]);
    const lat = Number(loc.coordinates[1]);
    if (Number.isFinite(lat) && Number.isFinite(lng)) return { lat, lng };
  }
  const c = doc.coordinates as { lat?: number; lng?: number } | undefined;
  if (c && Number.isFinite(c.lat) && Number.isFinite(c.lng)) {
    return { lat: c.lat!, lng: c.lng! };
  }
  return null;
}

export function writeEventGeoPoint(doc: Record<string, unknown>, lat: number, lng: number): void {
  doc.location = { type: 'Point', coordinates: [lng, lat] };
  doc.coordinates = { lat, lng };
}

/** Garante `location` espelhando coords. Retorna true se alterou o doc. */
export function syncEventLocationGeoJson(doc: Record<string, unknown>): boolean {
  const point = readEventGeoPoint(doc);
  if (!point) return false;

  const loc = doc.location as { type?: string; coordinates?: [number, number] } | undefined;
  const c = doc.coordinates as { lat?: number; lng?: number } | undefined;
  const locOk =
    loc?.type === 'Point' &&
    Array.isArray(loc.coordinates) &&
    loc.coordinates[0] === point.lng &&
    loc.coordinates[1] === point.lat;
  const coordOk = c?.lat === point.lat && c?.lng === point.lng;

  if (locOk && coordOk) return false;

  writeEventGeoPoint(doc, point.lat, point.lng);
  return true;
}

/** Falha em testes/CI se alguém persistir só `coordinates`. */
export function assertEventGeoQueryable(doc: Record<string, unknown>): void {
  const c = doc.coordinates as { lat?: number; lng?: number } | undefined;
  const hasCoords =
    c && Number.isFinite(c.lat) && Number.isFinite(c.lng);
  if (!hasCoords) return;

  const loc = doc.location as { type?: string; coordinates?: number[] } | undefined;
  const ok =
    loc?.type === 'Point' &&
    Array.isArray(loc.coordinates) &&
    loc.coordinates.length >= 2 &&
    Number.isFinite(loc.coordinates[0]) &&
    Number.isFinite(loc.coordinates[1]);
  if (!ok) {
    const id = String(doc.id || doc.externalId || '(sem id)');
    throw new Error(
      `[event-geo] Evento ${id} tem coordinates mas location GeoJSON ausente/inválido — busca GPS retorna zero.`
    );
  }
}