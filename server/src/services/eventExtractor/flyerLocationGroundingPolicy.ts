/** Critérios para acionar Google Search grounding (município/UF/bairro). */

export type FlyerGroundingEligibilityInput = {
  city: string;
  state: string;
  venueName: string;
  suggestedAddress: string;
  neighborhood: string;
  isOnline: boolean;
};

function venueIsGeneric(venueName: string): boolean {
  const v = venueName.trim().toLowerCase();
  return !v || v === 'local a confirmar' || v === 'online';
}

export function shouldInferFlyerMunicipalityWithGrounding(
  input: FlyerGroundingEligibilityInput
): { eligible: boolean; reason: string } {
  if (input.isOnline) {
    return { eligible: false, reason: 'evento_online' };
  }
  if (input.city.trim().length >= 2) {
    return { eligible: false, reason: 'cidade_ja_preenchida' };
  }

  const neighborhood = input.neighborhood.trim();
  const address = input.suggestedAddress.trim();
  const venue = input.venueName.trim();

  const hasAddress = address.length >= 6;
  const hasVenue = venue.length >= 4 && !venueIsGeneric(venue);
  const hasNeighborhood = neighborhood.length >= 2;

  if (!hasAddress && !hasVenue) {
    return { eligible: false, reason: 'sem_pista_local_para_busca' };
  }

  if (hasVenue && !hasAddress && !hasNeighborhood) {
    return { eligible: true, reason: 'nome_espaco_sem_municipio' };
  }
  if (hasAddress && !input.city.trim()) {
    return { eligible: true, reason: 'logradouro_sem_municipio' };
  }
  if (hasNeighborhood && hasVenue) {
    return { eligible: true, reason: 'bairro_e_espaco_sem_cidade' };
  }

  return { eligible: false, reason: 'pistas_insuficientes' };
}