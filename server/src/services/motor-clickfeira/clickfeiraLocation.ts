import { municipalityToCitySlug } from '../../utils/eventsIngestSchedule';
import {
  CLICKFEIRA_MUNICIPALITY_NAME,
  CLICKFEIRA_STATE_UF,
  CLICKFEIRA_TARGET_CITY_SLUG,
} from './clickfeiraConstants';

/** Indícios de realização fora de Feira (Salvador e região metropolitana). */
const SALVADOR_AREA_MARKERS: RegExp[] = [
  /\bsalvador\b/i,
  /\bpelourinho\b/i,
  /\bpatamares\b/i,
  /\bch[aá]cara\s+baluarte\b/i,
  /\barena\s+fonte\s+nova\b/i,
  /\bvila\s+caramuru\b/i,
  /\bwet[\s']*n[\s']*wild\b/i,
  /\bwet[\s-]+salvador\b/i,
  /\bporto\s+salvador\b/i,
  /\bshopping\s+da\s+bahia\b/i,
  /\bparque\s+de\s+exposi[cç][oõ]es\s+de\s+salvador\b/i,
  /\bparque\s+exposi[cç][oõ]es\s+salvador\b/i,
  /\bcandyall\b/i,
  /\bguetho\b/i,
  /\brio\s+vermelho\b/i,
  /\bbarra\s*\/\s*ondina\b/i,
  /\bcircuito\s+dod[oô]\b/i,
  /\bpra[cç]a\s+das\s+artes\b/i,
  /\bladeira\s+da\s+miseric[oó]rdia\b/i,
  /\bcaminho\s+das\s+estrelas\b/i,
  /\best[aá]dio\s+de\s+pitua[cç]u\b/i,
  /\bfonte\s+nova\b/i,
];

/** Locais / menções que indicam Feira de Santana mesmo sem o nome da cidade. */
const FEIRA_LOCAL_MARKERS: RegExp[] = [
  /\bfeira\s+de\s+santana\b/i,
  /\bfeira\s*\/\s*ba\b/i,
  /\btony\s+salles\b/i,
  /\bgaldino\s+leite\b/i,
  /\bjoia\s+da\s+princesa\b/i,
  /\barena\s+cajueiro\b/i,
  /\bparque\s+panor[aâ]mico\b/i,
  /\best[aá]dio\s+municipal\b/i,
  /\bpra[cç]a\s+da\s+matriz\b/i,
  /\bav(?:enida)?\s*get[uú]lio\b/i,
  /\bshopping\s+boulevard\b/i,
  /\bcentro\s+de\s+conven[cç][oõ]es\b.*feira/i,
];

const BATE_VOLTA_TITLE = /\bbate[\s-]?volta\b|\bexcurs[aã]o\b/i;

export type ClickFeiraListingDiscardReason =
  | 'bate_volta'
  | 'fora_feira'
  | 'data_invalida'
  | 'duplicate';

export function normalizeClickFeiraLocationText(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim();
}

export function textLooksLikeSalvadorArea(raw: string): boolean {
  const hay = normalizeClickFeiraLocationText(raw);
  if (!hay) return false;
  return SALVADOR_AREA_MARKERS.some((re) => re.test(hay));
}

export function textLooksLikeFeiraLocal(raw: string): boolean {
  const hay = normalizeClickFeiraLocationText(raw);
  if (!hay) return false;
  return FEIRA_LOCAL_MARKERS.some((re) => re.test(hay));
}

export function isClickFeiraBateVoltaListingCard(parts: {
  isBateVolta: boolean;
  title: string;
}): boolean {
  if (parts.isBateVolta) return true;
  return BATE_VOLTA_TITLE.test(parts.title);
}

/**
 * Mantém apenas eventos locais de Feira de Santana.
 * Descarta Salvador/SSA e excursões; aceita menção explícita ou venue típico de Feira.
 */
export function isClickFeiraFeiraLocalEvent(parts: {
  title: string;
  locationText: string;
}): boolean {
  const title = normalizeClickFeiraLocationText(parts.title);
  const locationText = normalizeClickFeiraLocationText(parts.locationText);
  const combined = `${title} ${locationText}`.trim();

  if (textLooksLikeSalvadorArea(combined)) return false;

  if (textLooksLikeFeiraLocal(combined)) return true;

  if (/\bsalvador\s*\/?\s*ba\b/i.test(locationText)) return false;

  return false;
}

export function resolveClickFeiraGeoFromLocation(locationText: string): {
  municipalityName: string;
  stateUf: string;
  citySlug: typeof CLICKFEIRA_TARGET_CITY_SLUG;
  venueName: string;
  address: string;
} {
  const venueName = normalizeClickFeiraLocationText(locationText) || 'Local a confirmar';
  const cityLine = `${CLICKFEIRA_MUNICIPALITY_NAME} - ${CLICKFEIRA_STATE_UF}`;
  return {
    municipalityName: CLICKFEIRA_MUNICIPALITY_NAME,
    stateUf: CLICKFEIRA_STATE_UF,
    citySlug: municipalityToCitySlug(
      CLICKFEIRA_MUNICIPALITY_NAME,
      CLICKFEIRA_STATE_UF
    ) as typeof CLICKFEIRA_TARGET_CITY_SLUG,
    venueName,
    address: venueName === 'Local a confirmar' ? cityLine : `${venueName}, ${cityLine}`,
  };
}