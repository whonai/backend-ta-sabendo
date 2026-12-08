import { formatEventTitle } from '../formatEventTitle';
import { detectSescIsFree } from '../sescIsFree';
import { sescCollectWindow } from '../sescIngestWindow';
import { parseSescSpSessionIso } from '../sescDateParse';
import { sescFetchJson } from '../sescHttp';
import type { SescNormalizedEvent, SescRegionalAdapter } from '../types';

const UF_SP = 'SP';
const SESC_SP_FILTER_BASE = 'https://www.sescsp.org.br/wp-json/wp/v1/atividades/filter';

type SescSpUnit = { name?: string | null; link?: string | null };
type SescSpCategory = { titulo?: string | null; link?: string | null };
type SescSpActivity = {
  id?: number;
  link?: string;
  titulo?: string;
  complemento?: string;
  unidade?: SescSpUnit[];
  categorias?: SescSpCategory[];
  imagem?: string;
  dataPrimeiraSessao?: string;
  dataProxSessao?: string;
  dataUltimaSessao?: string;
};

type SescSpFilterResponse = {
  data?: SescSpActivity[];
};

const SP_UNIT_CITY: Record<string, string> = {
  consolacao: 'São Paulo',
  pompeia: 'São Paulo',
  pinheiros: 'São Paulo',
  '24 de maio': 'São Paulo',
  belenzinho: 'São Paulo',
  'sao jose dos campos': 'São José dos Campos',
  campinas: 'Campinas',
  santos: 'Santos',
  ribeirao: 'Ribeirão Preto',
  sorocaba: 'Sorocaba',
  piracicaba: 'Piracicaba',
  bauru: 'Bauru',
  franca: 'Franca',
};

function resolveSpCity(unitName: string): string {
  const folded = unitName
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  for (const [needle, city] of Object.entries(SP_UNIT_CITY)) {
    if (folded.includes(needle)) return city;
  }
  return 'São Paulo';
}

function brDateParam(ymd: string): string {
  const [y, m, d] = ymd.split('-');
  return `${d}/${m}/${y}`;
}

async function fetchSpPage(page: number, fromYmd: string, toYmd: string): Promise<SescSpActivity[]> {
  const params = new URLSearchParams({
    tipo: 'atividade',
    ppp: '200',
    page: String(page),
    data_inicial: brDateParam(fromYmd),
    data_final: brDateParam(toYmd),
  });
  const url = `${SESC_SP_FILTER_BASE}?${params.toString()}`;
  const payload = await sescFetchJson<SescSpFilterResponse | SescSpActivity[]>(url);
  if (Array.isArray(payload)) return payload;
  return payload.data ?? [];
}

function mapSpActivity(row: SescSpActivity): SescNormalizedEvent | null {
  const id = row.id;
  if (!id) return null;

  const sessionIso =
    row.dataProxSessao || row.dataPrimeiraSessao || row.dataUltimaSessao || '';
  const when = parseSescSpSessionIso(sessionIso);
  if (!when) return null;

  const unitName = String(row.unidade?.[0]?.name || '').trim() || 'Unidade Sesc SP';
  const cityName = resolveSpCity(unitName);
  const title = formatEventTitle(String(row.titulo || '').trim());
  if (!title) return null;

  const hints = (row.categorias || [])
    .map((c) => String(c.titulo || '').trim())
    .filter(Boolean);
  const complement = String(row.complemento || '').trim();
  const linkPath = String(row.link || '').trim();
  const sourceUrl = linkPath
    ? `https://www.sescsp.org.br${linkPath.startsWith('/') ? linkPath : `/${linkPath}`}`
    : `https://www.sescsp.org.br/programacao/`;

  return {
    externalId: `${UF_SP}:${id}`,
    title,
    description: complement || title,
    date: when,
    timeTbd: false,
    venueName: unitName,
    cityName,
    uf: UF_SP,
    address: `${unitName}, ${cityName} - ${UF_SP}`,
    isFree: detectSescIsFree('', title),
    priceText: '',
    imageUrl: String(row.imagem || '').trim(),
    sourceUrl,
    categoryHints: hints,
  };
}

export const sescSpAdapter: SescRegionalAdapter = {
  uf: UF_SP,
  label: 'Sesc São Paulo',
  async collectEvents(): Promise<SescNormalizedEvent[]> {
    const { fromYmd, toYmd } = sescCollectWindow();
    const merged = new Map<number, SescSpActivity>();

    for (let page = 1; page <= 8; page += 1) {
      let rows: SescSpActivity[];
      try {
        rows = await fetchSpPage(page, fromYmd, toYmd);
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        if (page === 1) {
          console.warn(`[collect:sesc] Sesc SP indisponível (WAF/rede): ${message}`);
        }
        break;
      }
      if (rows.length === 0) break;
      for (const row of rows) {
        if (row.id) merged.set(row.id, row);
      }
      if (rows.length < 200) break;
    }

    const out: SescNormalizedEvent[] = [];
    for (const row of merged.values()) {
      const mapped = mapSpActivity(row);
      if (mapped) out.push(mapped);
    }
    return out;
  },
};