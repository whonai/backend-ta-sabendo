import {
  TICKETMAKER_DEFAULT_ESTADO,
  TICKETMAKER_MARKETING_ORIGIN,
} from './ticketmakerConstants';
import { ticketmakerFetchText } from './ticketmakerHttp';
import {
  parseTicketmakerListingFragment,
  type TicketmakerListingStub,
} from './parseTicketmakerListingFragment';

const CSRF_RE = /name="csrf-token"\s+content="([^"]+)"/i;

export type TicketmakerDiscoverySource = 'estado' | 'buscar';

async function fetchTicketmakerCsrfToken(cookieJar: Map<string, string>): Promise<string> {
  const html = await ticketmakerFetchText(`${TICKETMAKER_MARKETING_ORIGIN}/`, {
    headers: { Cookie: serializeCookies(cookieJar) },
  });
  const match = html.match(CSRF_RE);
  if (!match?.[1]) {
    throw new Error('CSRF token TicketMaker não encontrado na home');
  }
  return match[1];
}

function serializeCookies(jar: Map<string, string>): string {
  return [...jar.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
}

function absorbSetCookie(
  jar: Map<string, string>,
  headers: Headers
): void {
  const raw = headers.getSetCookie?.() ?? [];
  for (const line of raw) {
    const part = line.split(';')[0];
    const eq = part?.indexOf('=');
    if (eq == null || eq < 1) continue;
    jar.set(part!.slice(0, eq), part!.slice(eq + 1));
  }
}

async function ticketmakerPostForm(
  path: string,
  body: Record<string, string>,
  csrf: string,
  cookieJar: Map<string, string>
): Promise<string> {
  const response = await fetch(`${TICKETMAKER_MARKETING_ORIGIN}${path}`, {
    method: 'POST',
    headers: {
      'User-Agent': 'TaRolandoMotorTicketMaker/1.0',
      'Content-Type': 'application/x-www-form-urlencoded',
      'X-CSRF-TOKEN': csrf,
      'X-Requested-With': 'XMLHttpRequest',
      Cookie: serializeCookies(cookieJar),
    },
    body: new URLSearchParams(body).toString(),
    signal: AbortSignal.timeout(12_000),
  });
  absorbSetCookie(cookieJar, response.headers);
  if (!response.ok) {
    throw new Error(`POST ${path} HTTP ${response.status}`);
  }
  return response.text();
}

function mergeStubs(target: Map<string, TicketmakerListingStub>, stubs: TicketmakerListingStub[]): void {
  for (const stub of stubs) {
    const prev = target.get(stub.externalId);
    if (!prev) {
      target.set(stub.externalId, stub);
      continue;
    }
    if (prev.contentHash === stub.contentHash) continue;
    target.set(stub.externalId, {
      ...prev,
      ...stub,
      contentHash: stub.contentHash,
    });
  }
}

export type DiscoverTicketmakerOptions = {
  estado?: string;
  searchTerms?: string[];
  maxPages?: number;
};

export async function discoverTicketmakerListings(
  options?: DiscoverTicketmakerOptions
): Promise<TicketmakerListingStub[]> {
  const estado = options?.estado?.trim() || TICKETMAKER_DEFAULT_ESTADO;
  const searchTerms = options?.searchTerms ?? ['Salvador', 'Feira de Santana', 'Feira Santana'];
  const maxPages = Math.max(1, options?.maxPages ?? 1);

  const cookieJar = new Map<string, string>();
  const csrf = await fetchTicketmakerCsrfToken(cookieJar);
  const merged = new Map<string, TicketmakerListingStub>();

  try {
    const estadoHtml = await ticketmakerPostForm(
      '/get-eventos-estado',
      { estado },
      csrf,
      cookieJar
    );
    mergeStubs(merged, parseTicketmakerListingFragment(estadoHtml));
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.warn(`[collect:ticketmaker] descoberta estado=${estado} falhou: ${message}`);
  }

  for (let page = 0; page < maxPages; page += 1) {
    for (const term of searchTerms) {
      try {
        const html = await ticketmakerPostForm('/buscar', { buscar: term }, csrf, cookieJar);
        mergeStubs(merged, parseTicketmakerListingFragment(html));
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        console.warn(`[collect:ticketmaker] buscar="${term}" falhou: ${message}`);
      }
    }
  }

  return [...merged.values()];
}