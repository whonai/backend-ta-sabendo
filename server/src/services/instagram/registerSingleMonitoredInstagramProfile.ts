import { v4 as uuidv4 } from 'uuid';
import MonitoredInstagramProfileModel from '../../models/monitoredInstagramProfile';
import VenueModel from '../../models/venue';
import type { MonitoredInstagramProfile } from '../../types';
import { VenueLocationRequiredError } from '../geo/venueMapLocationPolicy';
import { resolveVenueForInstagramRegistration } from './resolveVenueForInstagramRegistration';

function normalizeUsername(raw: string): string {
  return raw.trim().replace(/^@+/, '').toLowerCase();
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

  const { venueId } = await resolveVenueForInstagramRegistration({
    username,
    venueId: input.venueId,
  });

  const conflictVenue = await MonitoredInstagramProfileModel.findOne({ venueId }).lean();
  if (conflictVenue && conflictVenue.username !== username) {
    throw new Error(
      `venueId ${venueId} já está monitorado como @${conflictVenue.username}. Escolha outro estabelecimento.`
    );
  }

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
  await VenueModel.findOneAndUpdate(
    { id: venueId },
    {
      instagramUsername: username,
      instagramSource: 'admin_profile_link',
      updatedAt: now,
    }
  );

  return { status: 'created', profile, venueId };
}

export { VenueLocationRequiredError };