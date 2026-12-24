import { isMeuBilhetePublicListingEvent, type MeuBilhetePublicEventRaw } from './parseMeuBilhetePublicApi';

/** Campos públicos costumam vir inline no bundle Nuxt (sem XHR manual para /api/config). */
export function parseMeuBilheteConfigFieldsFromHtml(html: string): Record<string, unknown> | null {
  const apiAccessToken = html.match(/apiAccessToken:"([^"]+)"/)?.[1]?.trim();
  const apiCompanyId = html.match(/apiCompanyId:"([^"]+)"/)?.[1]?.trim();
  if (!apiAccessToken || !apiCompanyId) return null;

  return {
    apiAccessToken,
    apiCompanyId,
    apiAccessPdv: html.match(/apiAccessPdv:"([^"]+)"/)?.[1]?.trim() ?? '',
    site: html.match(/site:"(https?:\/\/[^"]+)"/)?.[1]?.trim(),
    appName: html.match(/appName:"([^"]+)"/)?.[1]?.trim(),
  };
}

function looksLikeMeuBilhetePublicEventRow(value: unknown): value is MeuBilhetePublicEventRaw {
  if (!value || typeof value !== 'object') return false;
  const row = value as MeuBilhetePublicEventRaw;
  return isMeuBilhetePublicListingEvent(row);
}

function looksLikeMeuBilhetePublicEventList(value: unknown[]): boolean {
  if (value.length < 1) return false;
  const sample = value[0];
  return looksLikeMeuBilhetePublicEventRow(sample);
}

function mergeMeuBilhetePublicRows(
  target: Map<string, MeuBilhetePublicEventRaw>,
  rows: MeuBilhetePublicEventRaw[]
): void {
  for (const row of rows) {
    if (!looksLikeMeuBilhetePublicEventRow(row)) continue;
    const slug = row.slugs?.[0]?.trim().toLowerCase();
    const key = (slug || String(row.id ?? '').trim()).toLowerCase();
    if (!key) continue;
    target.set(key, row);
  }
}

/** Extrai listagem pública de JSON embutido na página (state Nuxt / payloads inline). */
export function extractMeuBilhetePublicEventsFromEmbeddedJson(
  json: unknown
): MeuBilhetePublicEventRaw[] {
  const byKey = new Map<string, MeuBilhetePublicEventRaw>();

  const walk = (value: unknown, depth = 0): void => {
    if (value == null || depth > 14) return;

    if (Array.isArray(value)) {
      if (looksLikeMeuBilhetePublicEventList(value)) {
        mergeMeuBilhetePublicRows(byKey, value as MeuBilhetePublicEventRaw[]);
        return;
      }
      for (const entry of value) walk(entry, depth + 1);
      return;
    }

    if (typeof value === 'object') {
      for (const entry of Object.values(value as Record<string, unknown>)) {
        walk(entry, depth + 1);
      }
    }
  };

  walk(json);
  return [...byKey.values()];
}

export function extractMeuBilhetePublicEventsFromHtml(html: string): MeuBilhetePublicEventRaw[] {
  const scriptPayloads = [
    ...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/gi),
  ].map((match) => match[1] ?? '');

  const byKey = new Map<string, MeuBilhetePublicEventRaw>();
  for (const chunk of scriptPayloads) {
    if (!chunk.includes('startDate') || !chunk.includes('slugs')) continue;
    const jsonLike = chunk.match(/\[[\s\S]*"slugs"[\s\S]*\]/);
    if (!jsonLike) continue;
    try {
      const parsed = JSON.parse(jsonLike[0]) as unknown;
      if (Array.isArray(parsed) && looksLikeMeuBilhetePublicEventList(parsed)) {
        mergeMeuBilhetePublicRows(byKey, parsed as MeuBilhetePublicEventRaw[]);
      }
    } catch {
      /* trecho não é JSON puro */
    }
  }

  return [...byKey.values()];
}

export function findMeuBilhetePublicEventBySlug(
  rows: MeuBilhetePublicEventRaw[],
  slug: string
): MeuBilhetePublicEventRaw | undefined {
  const key = slug.trim().toLowerCase();
  if (!key) return undefined;
  return rows.find((row) => row.slugs?.[0]?.trim().toLowerCase() === key);
}