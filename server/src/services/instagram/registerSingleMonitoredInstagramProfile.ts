import { v4 as uuidv4 } from 'uuid';
import {
  curatedVenueDisplayName,
  displayNameFromInstagramUsername,
  findCuratedInstagramVenueByUsername,
  resolveCuratedVenueId,
  venueIdForInstagramUsername,
  type CuratedInstagramVenueSegment,
} from '../../data/curatedInstagramVenues';
import MonitoredInstagramProfileModel from '../../models/monitoredInstagramProfile';
import VenueModel from '../../models/venue';
import type { MonitoredInstagramProfile } from '../../types';
import { seedVenues } from '../../seedData';

const DEFAULT_COORDS = { lat: -12.2664, lng: -38.9663 };
const PLACEHOLDER_PHOTO =
  'https://images.unsplash.com/photo-1514933651103-005eec06c04b?auto=format&fit=crop&w=600&q=80';

function normalizeUsername(raw: string): string {
  return raw.trim().replace(/^@+/, '').toLowerCase();
}

function categoryForSegment(segment: CuratedInstagramVenueSegment): string {
  switch (segment) {
    case 'bares_botecos_gastropub':
      return 'Bares & Gastropubs (curado IG)';
    case 'restaurantes_noturnos':
      return 'Restaurantes noturnos (curado IG)';
    case 'casas_de_shows':
      return 'Casas de shows (curado IG)';
    default:
      return 'Estabelecimento (curado IG)';
  }
}

async function ensureVenueForUsername(username: string, venueId: string): Promise<void> {
  const existing = await VenueModel.findOne({ id: venueId }).lean();
  if (existing) return;

  const fromSeed = seedVenues.find((v) => v.id === venueId);
  if (fromSeed) {
    await VenueModel.create({ ...fromSeed, source: 'curated' });
    return;
  }

  const curated = findCuratedInstagramVenueByUsername(username);
  if (curated && resolveCuratedVenueId(curated) === venueId) {
    const now = new Date().toISOString();
    await VenueModel.create({
      id: venueId,
      source: 'curated',
      name: curatedVenueDisplayName(curated),
      category: categoryForSegment(curated.segment),
      isVerified: false,
      address: 'Feira de Santana, BA',
      neighborhood: 'Feira de Santana',
      coordinates: DEFAULT_COORDS,
      photoUrl: PLACEHOLDER_PHOTO,
      description: `Catálogo curado Instagram @${username}`,
      openingHours: '',
      activeEventsCount: 0,
      claimedByOwner: false,
      instagramUsername: username,
      instagramSource: 'curated',
      createdAt: now,
      updatedAt: now,
    });
    return;
  }

  const byIg = await VenueModel.findOne({ instagramUsername: username }).lean();
  if (byIg && String(byIg.id) === venueId) return;

  const now = new Date().toISOString();
  await VenueModel.create({
    id: venueId,
    source: 'instagram_register',
    name: displayNameFromInstagramUsername(username),
    category: 'Estabelecimento (cadastro rápido IG)',
    isVerified: false,
    address: 'Feira de Santana, BA',
    neighborhood: 'Feira de Santana',
    coordinates: DEFAULT_COORDS,
    photoUrl: PLACEHOLDER_PHOTO,
    description: `Cadastrado pelo admin ao monitorar @${username}. Ajuste endereço/coords depois se precisar.`,
    openingHours: '',
    activeEventsCount: 0,
    claimedByOwner: false,
    instagramUsername: username,
    instagramSource: 'admin_register_single',
    createdAt: now,
    updatedAt: now,
  });
}

export type RegisterSingleMonitoredProfileInput = {
  username: string;
  venueId?: string;
  active?: boolean;
};

export type RegisterSingleMonitoredProfileResult =
  | { status: 'created'; profile: MonitoredInstagramProfile; venueId: string }
  | { status: 'already_monitored'; profile: MonitoredInstagramProfile };

export async function registerSingleMonitoredInstagramProfile(
  input: RegisterSingleMonitoredProfileInput
): Promise<RegisterSingleMonitoredProfileResult> {
  const username = normalizeUsername(input.username);
  if (!username) {
    throw new Error('username é obrigatório');
  }

  const existing = await MonitoredInstagramProfileModel.findOne({ username }).lean();
  if (existing) {
    return {
      status: 'already_monitored',
      profile: existing as unknown as MonitoredInstagramProfile,
    };
  }

  let venueId = String(input.venueId || '').trim();

  if (!venueId) {
    const curated = findCuratedInstagramVenueByUsername(username);
    if (curated) {
      venueId = resolveCuratedVenueId(curated);
    }
  }

  if (!venueId) {
    const venueByIg = await VenueModel.findOne({ instagramUsername: username }).lean();
    if (venueByIg?.id) {
      venueId = String(venueByIg.id);
    }
  }

  if (!venueId) {
    venueId = venueIdForInstagramUsername(username);
  }

  const conflictVenue = await MonitoredInstagramProfileModel.findOne({ venueId }).lean();
  if (conflictVenue && conflictVenue.username !== username) {
    throw new Error(
      `venueId ${venueId} já está monitorado como @${conflictVenue.username}. Escolha outro estabelecimento.`
    );
  }

  await ensureVenueForUsername(username, venueId);

  const now = new Date().toISOString();
  const profile: MonitoredInstagramProfile = {
    id: uuidv4(),
    username,
    instagramUrl: `https://instagram.com/${username}`,
    venueId,
    active: input.active !== false,
    createdAt: now,
    updatedAt: now,
  };

  await MonitoredInstagramProfileModel.create(profile);
  return { status: 'created', profile, venueId };
}