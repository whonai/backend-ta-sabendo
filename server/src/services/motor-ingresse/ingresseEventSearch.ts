import {
  INGRESSE_DEFAULT_COMPANY_ID,
  INGRESSE_EVENT_SEARCH_ORIGIN,
  INGRESSE_SEARCH_ORDER_BY,
  INGRESSE_SEARCH_PAGE_SIZE,
} from './ingresseConstants';
import { ingresseFetchJson, sleepIngresseRateLimit } from './ingresseHttp';
import type { IngresseSearchApiResponse } from './parseIngresseSearchResponse';
import type { IngresseSearchScope } from './types';

export type IngresseEventSearchQuery = {
  companyId?: number;
  offset?: number;
  size?: number;
  from?: string;
  to?: string;
};

export function ingresseEventSearchUrl(
  scope: IngresseSearchScope,
  query: IngresseEventSearchQuery = {}
): string {
  const companyId = query.companyId ?? INGRESSE_DEFAULT_COMPANY_ID;
  const params = new URLSearchParams();
  params.set('size', String(query.size ?? INGRESSE_SEARCH_PAGE_SIZE));
  params.set('offset', String(query.offset ?? 0));
  params.set('orderBy', INGRESSE_SEARCH_ORDER_BY);
  params.set('from', query.from ?? 'now-6h');
  params.set('to', query.to ?? 'now+45d');

  if (scope.stateUf) {
    params.set('state', String(scope.stateUf).trim().toLowerCase());
  }
  if (scope.city) {
    params.set('city', scope.city.trim().toLowerCase());
  }

  return `${INGRESSE_EVENT_SEARCH_ORIGIN}/${companyId}?${params.toString()}`;
}

export async function fetchIngresseEventSearchPage(
  scope: IngresseSearchScope,
  query: IngresseEventSearchQuery = {}
): Promise<IngresseSearchApiResponse> {
  const url = ingresseEventSearchUrl(scope, query);
  await sleepIngresseRateLimit();
  return ingresseFetchJson<IngresseSearchApiResponse>(url);
}