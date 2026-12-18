export type TicketmakerTargetCitySlug = 'salvador-ba' | 'feira-de-santana-ba';

function fold(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

export function resolveTicketmakerCityFromLocationText(
  locationText: string
): TicketmakerTargetCitySlug | null {
  const hay = fold(locationText);
  if (!hay) return null;

  if (
    hay.includes('feira de santana') ||
    hay.includes('feira/santana') ||
    /\bfsa\b/.test(hay)
  ) {
    return 'feira-de-santana-ba';
  }

  if (
    hay.includes('salvador/ba') ||
    hay.includes('salvador / ba') ||
    hay.includes('salvador-ba') ||
    /(^|[^\w])salvador([^\w]|$)/.test(hay)
  ) {
    return 'salvador-ba';
  }

  return null;
}

export function ticketmakerLocationMatchesTargetCities(locationText: string): boolean {
  return resolveTicketmakerCityFromLocationText(locationText) !== null;
}