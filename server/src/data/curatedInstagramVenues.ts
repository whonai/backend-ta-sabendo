/** Catálogo curado — apenas @ monitorados (pipeline Instagram). */

export type CuratedInstagramVenueSegment =
  | 'bares_botecos_gastropub'
  | 'restaurantes_noturnos'
  | 'casas_de_shows';

export type CuratedInstagramVenueRef = {
  username: string;
  segment: CuratedInstagramVenueSegment;
  /** Se já existe venue no seed/OSM, force o id. */
  venueId?: string;
};

export function venueIdForInstagramUsername(username: string): string {
  const safe = username.replace(/\./g, '_').replace(/@/g, '');
  return `venue_ig_${safe}`;
}

export function displayNameFromInstagramUsername(username: string): string {
  return username.replace(/\./g, ' ').replace(/_/g, ' ');
}

function venueIdForUsername(username: string): string {
  return venueIdForInstagramUsername(username);
}

function slugToTitle(username: string): string {
  return displayNameFromInstagramUsername(username);
}

export const CURATED_INSTAGRAM_VENUES: CuratedInstagramVenueRef[] = [
  { username: 'aragasbar', segment: 'bares_botecos_gastropub' },
  { username: 'varandinha_fsa', segment: 'bares_botecos_gastropub', venueId: 'venue_varandinha' },
  { username: 'aguafrescafsa', segment: 'bares_botecos_gastropub' },
  { username: 'flordesal.fsa', segment: 'bares_botecos_gastropub' },
  { username: 'thepub_choperia', segment: 'bares_botecos_gastropub' },
  { username: 'botecobistro.fsa', segment: 'bares_botecos_gastropub' },
  { username: 'amobotecodabeta', segment: 'bares_botecos_gastropub' },
  { username: 'duc.nossobar', segment: 'bares_botecos_gastropub' },
  { username: 'menubarerestaurante', segment: 'bares_botecos_gastropub' },
  { username: 'seenfeira', segment: 'restaurantes_noturnos' },
  { username: 'casaparrilla.fsa', segment: 'restaurantes_noturnos' },
  { username: 'natto.restaurante', segment: 'restaurantes_noturnos' },
  { username: 'grissini.gastronomia', segment: 'restaurantes_noturnos' },
  { username: 'tocadocaipirarestaurante', segment: 'restaurantes_noturnos' },
  { username: 'iconeclub.oficial', segment: 'casas_de_shows' },
  { username: 'forroevinho', segment: 'bares_botecos_gastropub' },
];

export function resolveCuratedVenueId(ref: CuratedInstagramVenueRef): string {
  return ref.venueId ?? venueIdForUsername(ref.username);
}

export function curatedVenueDisplayName(ref: CuratedInstagramVenueRef): string {
  return slugToTitle(ref.username);
}

export const CURATED_INSTAGRAM_USERNAMES = CURATED_INSTAGRAM_VENUES.map(v => v.username);

export function findCuratedInstagramVenueByUsername(
  rawUsername: string
): CuratedInstagramVenueRef | undefined {
  const normalized = rawUsername.trim().replace(/^@/, '').toLowerCase();
  return CURATED_INSTAGRAM_VENUES.find((ref) => ref.username.toLowerCase() === normalized);
}