import MonitoredInstagramProfileModel from '../../models/monitoredInstagramProfile';
import VenueModel from '../../models/venue';
import {
  assertVenueEligibleForInstagramMonitoring,
  VenueLocationRequiredError,
} from '../geo/venueMapLocationPolicy';

function normalizeUsername(raw: string): string {
  return raw.trim().replace(/^@+/, '').toLowerCase();
}

export type ResolveVenueForInstagramRegistrationResult = {
  venueId: string;
};

/** Exige venue já salvo via POST /admin/venues (cadastro com CEP). */
export async function resolveVenueForInstagramRegistration(input: {
  username: string;
  venueId?: string;
}): Promise<ResolveVenueForInstagramRegistrationResult> {
  const username = normalizeUsername(input.username);
  if (!username) {
    throw new Error('username é obrigatório');
  }

  const venueId = String(input.venueId || '').trim();
  if (!venueId) {
    throw new VenueLocationRequiredError(
      `@${username}: informe venueId. Fluxo: Curadoria → Cadastrar estabelecimento (CEP) → Perfis @ com @ + estabelecimento.`
    );
  }

  const venueRaw = await VenueModel.findOne({ id: venueId }).lean();
  assertVenueEligibleForInstagramMonitoring(
    venueRaw as Record<string, unknown> | null,
    `@${username}`
  );

  return { venueId };
}

export async function canRegisterInstagramUsername(username: string): Promise<{
  canRegister: boolean;
  reason?: string;
  venueId?: string;
}> {
  const clean = username.trim().replace(/^@+/, '').toLowerCase();
  const monitored = await MonitoredInstagramProfileModel.findOne({ username: clean }).lean();
  if (monitored) {
    return { canRegister: true, venueId: String(monitored.venueId) };
  }
  return {
    canRegister: false,
    reason:
      'Na 1ª coleta de posts (Apify+Gemini), tentamos cadastro automático se o IG trouxer endereço. Ou cadastre manual com CEP em Curadoria.',
  };
}