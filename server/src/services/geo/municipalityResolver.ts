import fs from 'fs';
import { MUNICIPALITIES_DATA_FILE } from '../../constants/municipality';
import { lookupTouristDistrictByCitySlug } from '@ta-rolando/motor-sympla';
import { municipalityToCitySlug } from '../../utils/eventsIngestSchedule';

export type MunicipalityCatalogEntry = {
  id: string;
  name: string;
  uf: string;
  lat: number;
  lng: number;
};

export type MunicipalityFields = {
  municipalityIbgeId: string;
  municipalityName: string;
  municipalityUf: string;
};

let catalog: MunicipalityCatalogEntry[] | null = null;

function loadCatalog(): MunicipalityCatalogEntry[] {
  if (catalog) return catalog;
  const raw = fs.readFileSync(MUNICIPALITIES_DATA_FILE, 'utf8').replace(/^\uFEFF/, '');
  catalog = JSON.parse(raw) as MunicipalityCatalogEntry[];
  return catalog;
}

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function readCoords(record: Record<string, unknown>): { lat: number; lng: number } | null {
  const c = record.coordinates as { lat?: number; lng?: number } | undefined;
  if (c && typeof c.lat === 'number' && typeof c.lng === 'number') {
    return { lat: c.lat, lng: c.lng };
  }
  return null;
}

export function hasMunicipalityFields(record: Record<string, unknown>): boolean {
  const id = String(record.municipalityIbgeId || '').trim();
  const name = String(record.municipalityName || '').trim();
  const uf = String(record.municipalityUf || '').trim();
  return Boolean(id && name && uf);
}

export function municipalityFieldsFromCatalogEntry(entry: MunicipalityCatalogEntry): MunicipalityFields {
  return {
    municipalityIbgeId: entry.id,
    municipalityName: entry.name,
    municipalityUf: entry.uf,
  };
}

export function resolveMunicipalityByCoordinates(coords: {
  lat: number;
  lng: number;
}): MunicipalityFields {
  const rows = loadCatalog();
  let best = rows[0];
  let bestKm = Number.POSITIVE_INFINITY;
  for (const row of rows) {
    const km = haversineKm(coords.lat, coords.lng, row.lat, row.lng);
    if (km < bestKm) {
      bestKm = km;
      best = row;
    }
  }
  return municipalityFieldsFromCatalogEntry(best);
}

export function resolveMunicipalityById(ibgeId: string): MunicipalityFields | null {
  const rows = loadCatalog();
  const found = rows.find((r) => r.id === ibgeId);
  return found ? municipalityFieldsFromCatalogEntry(found) : null;
}

export function resolveMunicipalityCenterById(
  ibgeId: string
): { lat: number; lng: number } | null {
  const rows = loadCatalog();
  const found = rows.find((r) => r.id === ibgeId.trim());
  if (!found) return null;
  if (!Number.isFinite(found.lat) || !Number.isFinite(found.lng)) return null;
  return { lat: found.lat, lng: found.lng };
}

export function resolveMunicipalityByCitySlug(citySlug: string): MunicipalityFields | null {
  const slug = citySlug.trim().toLowerCase();
  if (!slug) return null;
  const rows = loadCatalog();
  const matchRow = (targetSlug: string): MunicipalityFields | null => {
    for (const row of rows) {
      if (municipalityToCitySlug(row.name, row.uf) === targetSlug) {
        return municipalityFieldsFromCatalogEntry(row);
      }
    }
    return null;
  };

  const direct = matchRow(slug);
  if (direct) return direct;

  const district = lookupTouristDistrictByCitySlug(slug);
  if (district) {
    const officialSlug = municipalityToCitySlug(
      district.municipalityName,
      district.municipalityUf
    );
    return matchRow(officialSlug);
  }

  return null;
}

/**
 * Garante município IBGE no documento de evento ou venue.
 * Prioridade: campos explícitos → venue vinculado → coordenadas.
 */
export function ensureMunicipalityOnRecord(
  record: Record<string, unknown>,
  venue?: Record<string, unknown> | null
): MunicipalityFields | null {
  if (hasMunicipalityFields(record)) {
    return {
      municipalityIbgeId: String(record.municipalityIbgeId),
      municipalityName: String(record.municipalityName),
      municipalityUf: String(record.municipalityUf),
    };
  }

  if (venue && hasMunicipalityFields(venue)) {
    const fields = {
      municipalityIbgeId: String(venue.municipalityIbgeId),
      municipalityName: String(venue.municipalityName),
      municipalityUf: String(venue.municipalityUf),
    };
    Object.assign(record, fields);
    return fields;
  }

  const venueCoords = venue ? readCoords(venue) : null;
  const eventCoords = readCoords(record);
  const coords = eventCoords ?? venueCoords;
  if (!coords) return null;

  const fields = resolveMunicipalityByCoordinates(coords);
  Object.assign(record, fields);
  return fields;
}

export function applyMunicipalityFieldsToRecord(
  record: Record<string, unknown>,
  fields: MunicipalityFields
): void {
  record.municipalityIbgeId = fields.municipalityIbgeId;
  record.municipalityName = fields.municipalityName;
  record.municipalityUf = fields.municipalityUf;
}