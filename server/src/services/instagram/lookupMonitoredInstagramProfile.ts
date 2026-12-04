import MonitoredInstagramProfileModel from '../../models/monitoredInstagramProfile';
import VenueModel from '../../models/venue';
import { canRegisterInstagramUsername } from './resolveVenueForInstagramRegistration';
import {
  findInstagramSourceEventsForDay,
  type InstagramSourceEventsTodaySnapshot,
} from './instagramSourceEventsToday';
import {
  findStoredPostCollectionGate,
  type ApifyCollectGateSnapshot,
} from './instagramStoredPostCollection';

export type InstagramProfileLookupRole =
  | 'monitored_establishment'
  | 'content_source_only';

export type InstagramProfileLookupResult = {
  username: string;
  monitored: boolean;
  /** Como o admin deve interpretar este @ na coleta Apify (posts). */
  instagramRole: InstagramProfileLookupRole;
  /** Texto curto para o painel admin (front). */
  apifyPostsHint: string;
  /** Posts + carrossel não exige perfil na lista de monitorados. */
  canCollectApifyPostsWithoutCadastro: boolean;
  profileId?: string;
  venueId?: string;
  venueName?: string;
  active?: boolean;
  registerPreview?: {
    canRegister: boolean;
    venueId?: string;
    blockReason?: string;
  };
  /** Eventos já extraídos hoje para este @ (Mongo — sem Apify). */
  existingEventsToday?: InstagramSourceEventsTodaySnapshot;
  /** Coleta Apify já persistida — bloqueia novo 3. Coletar até lixeira. */
  apifyCollectGate?: ApifyCollectGateSnapshot | null;
};

const APIFY_POSTS_HINT_MONITORED =
  '@ já vinculado a um estabelecimento. Coleta: POST /api/admin/instagram/collect-apify-gemini-posts (local na tag do post).';

const APIFY_POSTS_HINT_CONTENT_SOURCE =
  '@ fonte (divulgador). Coleta o último post e manda o flyer pro Gemini — tag de local no IG é opcional.';

function normalizeUsername(raw: string): string {
  return raw.trim().replace(/^@+/, '').toLowerCase();
}

export async function lookupMonitoredInstagramProfile(
  rawUsername: string
): Promise<InstagramProfileLookupResult | null> {
  const username = normalizeUsername(rawUsername);
  if (!username) return null;

  const [existingEventsToday, apifyCollectGate] = await Promise.all([
    findInstagramSourceEventsForDay(username),
    findStoredPostCollectionGate(username),
  ]);

  const profile = await MonitoredInstagramProfileModel.findOne({ username }).lean();
  if (profile) {
    const venueRaw = await VenueModel.findOne({ id: String(profile.venueId) }).lean();
    const venue = venueRaw as Record<string, unknown> | null;
    return {
      username,
      monitored: true,
      instagramRole: 'monitored_establishment',
      apifyPostsHint: APIFY_POSTS_HINT_MONITORED,
      canCollectApifyPostsWithoutCadastro: true,
      profileId: String(profile.id),
      venueId: String(profile.venueId),
      venueName: venue?.name ? String(venue.name) : String(profile.venueId),
      active: profile.active !== false,
      existingEventsToday,
      apifyCollectGate,
    };
  }

  const reg = await canRegisterInstagramUsername(username);
  return {
    username,
    monitored: false,
    instagramRole: 'content_source_only',
    apifyPostsHint: APIFY_POSTS_HINT_CONTENT_SOURCE,
    canCollectApifyPostsWithoutCadastro: true,
    registerPreview: {
      canRegister: reg.canRegister,
      venueId: reg.venueId,
      blockReason: reg.reason,
    },
    existingEventsToday,
    apifyCollectGate,
  };
}