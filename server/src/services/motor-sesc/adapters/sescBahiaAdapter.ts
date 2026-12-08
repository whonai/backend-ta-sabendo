import { detectSescIsFree } from '../sescIsFree';
import { formatEventTitle } from '../formatEventTitle';
import { sescFetchJson } from '../sescHttp';
import type { SescNormalizedEvent, SescRegionalAdapter } from '../types';
import {
  buildBrazilDate,
  parseBrazilianSlashDate,
  parseHmFromText,
  stripHtmlToText,
} from '../sescDateParse';
import { isSescEventInCollectRange, sescCollectWindow } from '../sescIngestWindow';

const SESC_BA_API =
  'https://sescbahia.azurewebsites.net/gerenciador/api/Evento/GetAllPagedExternalLimited/';
const SESC_BA_PORTAL_ID = 151;
const SESC_BA_USER_ID = '1f09c0d2-7d49-4804-ba12-b4725f4589ae';
const UF_BA = 'BA';

type SescBahiaApiCity = {
  Titulo?: string;
  UfId?: number;
};

type SescBahiaApiEvent = {
  Id: number;
  Titulo?: string;
  Resumo?: string | null;
  Conteudo?: string | null;
  DtInicial?: string | null;
  HoraInicial?: string | null;
  Local?: string | null;
  Cidade?: SescBahiaApiCity | null;
  Imagem?: string | null;
  Valores?: string | null;
  Categorias?: Array<{ Titulo?: string | null }> | null;
};

function mapBahiaCityName(raw: string | undefined): string {
  return String(raw || '')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseBahiaEventStart(row: SescBahiaApiEvent): { date: Date; timeTbd: boolean } | null {
  const dt = String(row.DtInicial || '').trim();
  const fromSlash = parseBrazilianSlashDate(dt);
  if (!fromSlash || Number.isNaN(fromSlash.getTime())) return null;

  const timeRaw = String(row.HoraInicial || '').trim();
  const hm = parseHmFromText(timeRaw);
  if (!hm) {
    const noon = buildBrazilDate(
      fromSlash.getFullYear(),
      fromSlash.getMonth() + 1,
      fromSlash.getDate(),
      null
    );
    return { date: noon, timeTbd: true };
  }

  const y = fromSlash.getFullYear();
  const m = fromSlash.getMonth() + 1;
  const d = fromSlash.getDate();
  const when = buildBrazilDate(y, m, d, hm);
  if (Number.isNaN(when.getTime())) return null;
  return { date: when, timeTbd: false };
}

function mapBahiaRow(row: SescBahiaApiEvent): SescNormalizedEvent | null {
  if (!row.Id) return null;
  const schedule = parseBahiaEventStart(row);
  if (!schedule) return null;

  const title = formatEventTitle(String(row.Titulo || '').trim());
  if (!title) return null;

  const cityName = mapBahiaCityName(row.Cidade?.Titulo);
  const venueName = String(row.Local || '').trim() || 'Unidade Sesc Bahia';
  const description =
    stripHtmlToText(String(row.Conteudo || row.Resumo || '')).slice(0, 4_000) || title;
  const priceText = String(row.Valores || '').trim();
  const hints = (row.Categorias || [])
    .map((c) => String(c.Titulo || '').trim())
    .filter(Boolean);
  const isFree = detectSescIsFree(priceText, title);

  const sourceUrl = `https://www.sescbahia.com.br/portal/detalhe-evento/${row.Id}`;

  return {
    externalId: `${UF_BA}:${row.Id}`,
    title,
    description,
    date: schedule.date,
    timeTbd: schedule.timeTbd,
    venueName,
    cityName: cityName || 'Salvador',
    uf: UF_BA,
    address: cityName ? `${venueName}, ${cityName} - ${UF_BA}` : `${venueName} - ${UF_BA}`,
    isFree,
    priceText: priceText || (isFree ? 'Gratuito' : ''),
    imageUrl: String(row.Imagem || '').trim(),
    sourceUrl,
    categoryHints: hints,
  };
}

async function fetchBahiaEvents(): Promise<SescBahiaApiEvent[]> {
  const body = {
    page: 1,
    idioma_id: 1,
    user_id: SESC_BA_USER_ID,
    portalId: SESC_BA_PORTAL_ID,
    limite: 500,
  };
  const rows = await sescFetchJson<SescBahiaApiEvent[]>(SESC_BA_API, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return Array.isArray(rows) ? rows : [];
}

export const sescBahiaAdapter: SescRegionalAdapter = {
  uf: UF_BA,
  label: 'Sesc Bahia',
  async collectEvents(): Promise<SescNormalizedEvent[]> {
    const window = sescCollectWindow();
    const rows = await fetchBahiaEvents();
    const out: SescNormalizedEvent[] = [];
    for (const row of rows) {
      const mapped = mapBahiaRow(row);
      if (!mapped) continue;
      if (!isSescEventInCollectRange(mapped.date, window)) continue;
      out.push(mapped);
    }
    return out;
  },
};