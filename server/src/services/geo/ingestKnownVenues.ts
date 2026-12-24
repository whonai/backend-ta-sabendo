import {
  applyFeiraKnownVenueHints,
  normalizeIngestNeighborhood,
} from './feiraKnownVenues';
import { applySalvadorKnownVenueHints } from './salvadorKnownVenues';

export { normalizeIngestNeighborhood };

/** Hints de local conhecidos por município (Feira / Salvador) antes da geocodificação. */
export function applyIngestKnownVenueHints(input: {
  venueName: string;
  neighborhood?: string;
  citySlug?: string;
  municipalityName?: string | null;
}): { venueName: string; neighborhood: string } {
  const feira = applyFeiraKnownVenueHints(input);
  return applySalvadorKnownVenueHints({
    ...input,
    venueName: feira.venueName,
    neighborhood: feira.neighborhood,
  });
}