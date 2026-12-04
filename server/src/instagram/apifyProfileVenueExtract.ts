import {
  geocodeQueryFromBioLink,
  parseCoordinatesFromExternalUrl,
} from './apifyMapsLinkParse';
import { normalizePostalCode } from '../services/geo/venueMapLocationPolicy';

export type ApifyLocationTrack = 'post_location' | 'bio_address' | 'bio_link';

export type ApifyVenueDraftFromProfile = {
  username: string;
  name: string;
  address: string;
  neighborhood: string;
  postalCode?: string;
  coordinates?: { lat: number; lng: number };
  biography?: string;
  externalUrl?: string;
  locationTrack: ApifyLocationTrack;
  /** Texto usado na geocode quando não há lat/lng na pista. */
  geocodeHint?: string;
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : null;
}

type OwnerProfile = {
  name: string;
  biography: string;
  externalUrl: string;
};

function readOwnerProfile(
  rawRows: Record<string, unknown>[],
  username: string
): OwnerProfile {
  for (const row of rawRows) {
    const owner = asRecord(row.owner) ?? asRecord(row.parent) ?? row;
    const rowUser = String(owner.username ?? owner.ownerUsername ?? row.ownerUsername ?? '')
      .replace(/^@/, '')
      .toLowerCase();
    if (rowUser && rowUser !== username) continue;
    return {
      name: String(
        owner.fullName ?? owner.ownerFullName ?? row.ownerFullName ?? row.fullName ?? username
      ).trim(),
      biography: String(owner.biography ?? row.biography ?? '').trim(),
      externalUrl: String(
        owner.externalUrl ?? owner.externalLink ?? row.externalUrl ?? row.externalLink ?? ''
      ).trim(),
    };
  }
  return { name: username, biography: '', externalUrl: '' };
}

/** Pista 1: tag de local no post (locationName + lat + lng). */
function tryPostTaggedLocation(
  rawRows: Record<string, unknown>[],
  username: string
): Omit<ApifyVenueDraftFromProfile, 'username' | 'name' | 'biography' | 'externalUrl'> | null {
  for (const row of rawRows) {
    const rowUser = String(row.ownerUsername ?? asRecord(row.owner)?.username ?? '')
      .replace(/^@/, '')
      .toLowerCase();
    if (rowUser && rowUser !== username) continue;

    const locationName = String(
      row.locationName ?? asRecord(row.location)?.name ?? asRecord(row.location)?.locationName ?? ''
    ).trim();
    const lat = Number(
      row.lat ?? row.latitude ?? asRecord(row.location)?.lat ?? asRecord(row.location)?.latitude
    );
    const lng = Number(
      row.lng ?? row.longitude ?? asRecord(row.location)?.lng ?? asRecord(row.location)?.longitude
    );

    if (!locationName || !Number.isFinite(lat) || !Number.isFinite(lng)) {
      continue;
    }

    return {
      address: locationName,
      neighborhood: locationName.split(',')[0]?.trim() || locationName,
      coordinates: { lat, lng },
      locationTrack: 'post_location',
    };
  }
  return null;
}

function bioHasAddressPattern(bio: string): boolean {
  return /rua|av\.|avenida|estrada|rodovia|n[º°o]|\d{5}-?\d{3}/i.test(bio);
}

function normalizeBioAddress(bio: string): string {
  const lines = bio
    .split(/\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const addressLine =
    lines.find((l) => bioHasAddressPattern(l)) ||
    lines.find((l) => l.length >= 8 && /\d/.test(l)) ||
  '';
  return addressLine || (bioHasAddressPattern(bio) ? bio.replace(/\s+/g, ' ').trim() : '');
}

/** Pista 2: endereço escrito na bio. */
function tryBioAddress(owner: OwnerProfile): Omit<
  ApifyVenueDraftFromProfile,
  'username' | 'name' | 'externalUrl'
> | null {
  const address = normalizeBioAddress(owner.biography);
  if (!address) return null;

  const cep = normalizePostalCode(owner.biography);
  return {
    address,
    neighborhood: 'Centro',
    postalCode: cep.length === 8 ? cep : undefined,
    biography: owner.biography,
    locationTrack: 'bio_address',
    geocodeHint: [address, 'Bahia, Brasil'].join(', '),
  };
}

/** Pista 3: link da bio (maps com coords ou geocode pelo link). */
function tryBioLink(owner: OwnerProfile): Omit<
  ApifyVenueDraftFromProfile,
  'username' | 'name' | 'biography'
> | null {
  const link = owner.externalUrl.trim();
  if (!link) return null;

  const coords = parseCoordinatesFromExternalUrl(link);
  const label = link.length > 80 ? `${link.slice(0, 77)}…` : link;

  return {
    address: label,
    neighborhood: 'Centro',
    externalUrl: link,
    coordinates: coords ?? undefined,
    locationTrack: 'bio_link',
    geocodeHint: coords ? undefined : geocodeQueryFromBioLink(link, owner.name || 'local'),
  };
}

/** Pista 1 só neste post (local do evento — não depende do @). */
export function extractVenueDraftForPostRow(
  row: Record<string, unknown>,
  fallbackUsername: string
): ApifyVenueDraftFromProfile | null {
  const username = fallbackUsername.replace(/^@/, '').toLowerCase();
  const fromPost = tryPostTaggedLocation([row], username);
  if (!fromPost) return null;
  const name =
    fromPost.address.split(',')[0]?.trim() || fromPost.neighborhood || 'Local (post)';
  return {
    username,
    name,
    ...fromPost,
  };
}

/** Pistas 2 e 3 no perfil — só quando o @ é o estabelecimento. */
export function extractVenueDraftFromOwnerProfile(
  rawRows: Record<string, unknown>[],
  fallbackUsername: string
): ApifyVenueDraftFromProfile | null {
  const username = fallbackUsername.replace(/^@/, '').toLowerCase();
  if (rawRows.length === 0) return null;

  const owner = readOwnerProfile(rawRows, username);
  const name = owner.name || username;

  const fromBio = tryBioAddress(owner);
  if (fromBio) {
    return {
      username,
      name,
      externalUrl: owner.externalUrl || undefined,
      ...fromBio,
    };
  }

  const fromLink = tryBioLink(owner);
  if (fromLink) {
    return {
      username,
      name,
      biography: owner.biography || undefined,
      ...fromLink,
    };
  }

  return null;
}

/** Legado: tenta post em qualquer linha, depois owner (evitar para agregadores). */
export function extractApifyVenueDraftFromRows(
  rawRows: Record<string, unknown>[],
  fallbackUsername: string
): ApifyVenueDraftFromProfile | null {
  const username = fallbackUsername.replace(/^@/, '').toLowerCase();
  for (const row of rawRows) {
    const fromPost = extractVenueDraftForPostRow(row, username);
    if (fromPost) return fromPost;
  }
  return extractVenueDraftFromOwnerProfile(rawRows, username);
}