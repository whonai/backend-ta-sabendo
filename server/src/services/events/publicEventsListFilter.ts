import { touristDistrictAliasCitySlugsForOfficialSlug } from '@ta-rolando/motor-sympla';
import { PUBLIC_EVENT_STATUS_FILTER } from '../../utils/publicEvents';
import { municipalityToCitySlug } from '../../utils/eventsIngestSchedule';
import {
  resolveMunicipalityByCitySlug,
  resolveMunicipalityById,
  type MunicipalityFields,
} from '../geo/municipalityResolver';
import {
  applyPublicEventsDateHorizon,
  type PublicEventsPagination,
  parsePublicEventsPagination,
} from './publicEventsListPagination';
import { parseEventsListQuery, type EventsListScopeMeta } from './eventsListQuery';

function flattenMongoOrClauses(...clauses: Record<string, unknown>[]): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  for (const clause of clauses) {
    const inner = clause.$or;
    if (Array.isArray(inner)) {
      out.push(...(inner as Record<string, unknown>[]));
    } else {
      out.push(clause);
    }
  }
  return out;
}

function appendMongoAnd(filter: Record<string, unknown>, clause: Record<string, unknown>): void {
  const prev = filter.$and;
  if (Array.isArray(prev)) {
    prev.push(clause);
    return;
  }
  filter.$and = [clause];
}

/** Eventos no “grupo” da cidade — alinhado ao painel Eventos por cidade. */
export function buildCitySlugScopeFilter(citySlug: string): Record<string, unknown> {
  const slug = citySlug.trim().toLowerCase();
  const municipality = resolveMunicipalityByCitySlug(slug);
  if (!municipality) {
    return { citySlug: slug };
  }
  const { municipalityIbgeId } = municipality;
  const districtAliasSlugs = touristDistrictAliasCitySlugsForOfficialSlug(slug);
  const citySlugClauses: Record<string, unknown>[] = [{ citySlug: slug }];
  for (const aliasSlug of districtAliasSlugs) {
    citySlugClauses.push({ citySlug: aliasSlug });
  }
  return {
    $or: [
      ...citySlugClauses,
      {
        municipalityIbgeId,
        $or: [{ citySlug: { $exists: false } }, { citySlug: null }, { citySlug: '' }],
      },
    ],
  };
}

export function buildMunicipalityScopeFilter(
  ibgeId: string,
  fields: MunicipalityFields | null | undefined
): Record<string, unknown> {
  const slug =
    fields?.municipalityName && fields?.municipalityUf
      ? municipalityToCitySlug(fields.municipalityName, fields.municipalityUf)
      : '';
  if (!slug) {
    return { municipalityIbgeId: ibgeId };
  }
  const districtAliasSlugs = touristDistrictAliasCitySlugsForOfficialSlug(slug);
  const slugClauses: Record<string, unknown>[] = [{ citySlug: slug }];
  for (const aliasSlug of districtAliasSlugs) {
    slugClauses.push({ citySlug: aliasSlug });
  }
  return {
    $or: [{ municipalityIbgeId: ibgeId }, ...slugClauses],
  };
}

function enrichScopeFromCitySlug(scope: EventsListScopeMeta): EventsListScopeMeta {
  const slug = (scope.citySlug || '').trim().toLowerCase();
  if (!slug) return scope;
  const fields = resolveMunicipalityByCitySlug(slug);
  if (!fields) return scope;
  return {
    ...scope,
    municipalityIbgeId: fields.municipalityIbgeId,
    municipalityName: fields.municipalityName,
    municipalityUf: fields.municipalityUf,
  };
}

/**
 * Filtro Mongo para listagem pública — mesmo critério do motor “Eventos por cidade”
 * (status público + horizonte de datas + escopo geográfico).
 */
export function buildPublicEventsListMongoFilter(query: Record<string, string | undefined>): {
  filter: Record<string, unknown>;
  scope: EventsListScopeMeta | null;
} {
  const { filter, scope: rawScope } = parseEventsListQuery(query);
  let scope = rawScope;

  if (scope?.mode === 'citySlug' && scope.citySlug) {
    delete filter.citySlug;
    appendMongoAnd(filter, buildCitySlugScopeFilter(scope.citySlug));
    scope = enrichScopeFromCitySlug(scope);
  } else if (scope?.mode === 'municipality' && scope.municipalityIbgeId) {
    const id = scope.municipalityIbgeId;
    delete filter.municipalityIbgeId;
    appendMongoAnd(filter, buildMunicipalityScopeFilter(id, resolveMunicipalityById(id)));
  } else if (scope?.mode === 'geo' && scope.municipalityIbgeId?.trim()) {
    /** Sympla pode ter citySlug/IBGE sem `location`/`coordinates` no raio — alinha com admin por cidade. */
    const id = scope.municipalityIbgeId.trim();
    const geoOr = Array.isArray(filter.$or) ? (filter.$or as Record<string, unknown>[]) : [];
    delete filter.$or;
    appendMongoAnd(filter, {
      $or: flattenMongoOrClauses(
        ...geoOr,
        buildMunicipalityScopeFilter(id, resolveMunicipalityById(id))
      ),
    });
  }

  applyPublicEventsDateHorizon(filter, query);

  return {
    filter: { ...filter, ...PUBLIC_EVENT_STATUS_FILTER },
    scope,
  };
}

/** $match da agregação admin /events/by-city — sem escopo de cidade (todas as cidades). */
export function buildPublicEventsMotorByCityMatch(): Record<string, unknown> {
  const filter: Record<string, unknown> = {};
  applyPublicEventsDateHorizon(filter, {});
  return { ...filter, ...PUBLIC_EVENT_STATUS_FILTER };
}

export function canonicalMotorCityGroupKey(
  rawKey: string,
  municipalityName?: string,
  municipalityUf?: string
): string {
  const normalized = rawKey.trim().toLowerCase();
  if (resolveMunicipalityByCitySlug(normalized)) return normalized;
  const byId = resolveMunicipalityById(rawKey);
  if (byId) {
    return municipalityToCitySlug(byId.municipalityName, byId.municipalityUf);
  }
  const name = String(municipalityName || '').trim();
  const uf = String(municipalityUf || '').trim();
  if (name && uf) {
    return municipalityToCitySlug(name, uf);
  }
  return normalized || 'sem-cidade';
}

export function parsePublicEventsListRequest(query: Record<string, string | undefined>): {
  filter: Record<string, unknown>;
  scope: EventsListScopeMeta | null;
  pagination: PublicEventsPagination;
} {
  const { filter, scope } = buildPublicEventsListMongoFilter(query);
  const pagination = parsePublicEventsPagination(query);
  return { filter, scope, pagination };
}