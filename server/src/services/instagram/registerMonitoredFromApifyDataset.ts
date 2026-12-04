import { v4 as uuidv4 } from 'uuid';
import { isLikelyEstablishmentInstagramAccount } from '../../instagram/apifyInstagramAccountKind';
import { extractVenueDraftFromOwnerProfile } from '../../instagram/apifyProfileVenueExtract';
import MonitoredInstagramProfileModel from '../../models/monitoredInstagramProfile';
import VenueModel from '../../models/venue';
import type { MonitoredInstagramProfile } from '../../types';
import { VenueLocationRequiredError } from '../geo/venueMapLocationPolicy';
import { upsertVenueFromApifyDraft } from './upsertVenueFromApifyDraft';

function normalizeUsername(raw: string): string {
  return raw.trim().replace(/^@+/, '').toLowerCase();
}

/**
 * Cadastra @ monitorado só quando o IG parece conta do próprio estabelecimento (bio/link).
 * Agregador/divulgador: não cria venue pelo @.
 */
export async function registerMonitoredEstablishmentFromApifyDataset(input: {
  username: string;
  rawRows: Record<string, unknown>[];
}): Promise<{ venueId: string; profile: MonitoredInstagramProfile; created: boolean } | null> {
  const username = normalizeUsername(input.username);
  if (!username) {
    throw new Error('username é obrigatório');
  }

  const existingProfile = await MonitoredInstagramProfileModel.findOne({ username }).lean();
  if (existingProfile) {
    return {
      venueId: String(existingProfile.venueId),
      profile: existingProfile as unknown as MonitoredInstagramProfile,
      created: false,
    };
  }

  if (!isLikelyEstablishmentInstagramAccount(input.rawRows, username)) {
    return null;
  }

  const draft = extractVenueDraftFromOwnerProfile(input.rawRows, username);
  if (!draft) {
    throw new VenueLocationRequiredError(
      `@${username}: conta parece estabelecimento, mas bio/link sem endereço (pistas 2–3).`
    );
  }

  const venueId = await upsertVenueFromApifyDraft(draft);

  const conflictVenue = await MonitoredInstagramProfileModel.findOne({ venueId }).lean();
  if (conflictVenue && conflictVenue.username !== username) {
    throw new Error(
      `venueId ${venueId} já monitorado como @${conflictVenue.username}. Ajuste manualmente.`
    );
  }

  const now = new Date().toISOString();
  const profile: MonitoredInstagramProfile = {
    id: uuidv4(),
    username,
    instagramUrl: `https://instagram.com/${username}`,
    venueId,
    active: true,
    createdAt: now,
    updatedAt: now,
  };
  await MonitoredInstagramProfileModel.create(profile);
  await VenueModel.findOneAndUpdate(
    { id: venueId },
    { instagramUsername: username, updatedAt: now }
  );

  // eslint-disable-next-line no-console
  console.log(
    `[Instagram][Apify] @${username} monitorado (estabelecimento) → ${venueId} pista=${draft.locationTrack}`
  );

  return { venueId, profile, created: true };
}

/** @deprecated nome antigo — use registerMonitoredEstablishmentFromApifyDataset */
export async function registerMonitoredFromApifyDataset(
  input: Parameters<typeof registerMonitoredEstablishmentFromApifyDataset>[0]
): ReturnType<typeof registerMonitoredEstablishmentFromApifyDataset> {
  return registerMonitoredEstablishmentFromApifyDataset(input);
}