import {
  TICKETMAKER_DEFAULT_ESTADO,
  TICKETMAKER_MARKETING_ORIGIN,
  TICKETMAKER_MARKETING_ORIGINS,
} from './ticketmakerConstants';
import {
  TICKETMAKER_HTTP_USER_AGENT,
  describeTicketmakerFetchError,
  ticketmakerFetchResponse,
  ticketmakerHttpTimeoutMs,
  ticketmakerMarketingHttpTimeoutMs,
} from './ticketmakerHttp';
import {
  parseTicketmakerListingFragment,
  type TicketmakerListingStub,
} from './parseTicketmakerListingFragment';
import { logTicketmakerIngestError } from './ticketmakerIngestLog';

const META_CSRF_RE =
  /<meta\s+name=["']csrf-token["']\s+content=["']([^"']+)["']/i;
const META_CSRF_ALT_RE =
  /<meta\s+content=["']([^"']+)["']\s+name=["']csrf-token["']/i;
const INPUT_TOKEN_RE =
  /<input[^>]*\bname=["']_token["'][^>]*\bvalue=["']([^"']+)["']/i;
const INPUT_TOKEN_ALT_RE =
  /<input[^>]*\bvalue=["']([^"']+)["'][^>]*\bname=["']_token["']/i;

export type TicketmakerDiscoverySource = 'estado' | 'buscar';

export type DiscoverTicketmakerOptions = {
  estado?: string;
  searchTerms?: string[];
  maxPages?: number;
};

export type DiscoverTicketmakerResult = {
  stubs: TicketmakerListingStub[];
  errors: number;
};

type TicketmakerMarketingSession = {
  cookieJar: Map<string, string>;
  csrfToken: string;
};

function serializeCookies(jar: Map<string, string>): string {
  return [...jar.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
}

function absorbSetCookie(jar: Map<string, string>, headers: Headers): void {
  const raw = headers.getSetCookie?.() ?? [];
  for (const line of raw) {
    const part = line.split(';')[0];
    const eq = part?.indexOf('=');
    if (eq == null || eq < 1) continue;
    jar.set(part!.slice(0, eq), part!.slice(eq + 1));
  }
}

function decodeXsrfCookie(jar: Map<string, string>): string | undefined {
  const raw = jar.get('XSRF-TOKEN');
  if (!raw) return undefined;
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

function extractCsrfToken(html: string, cookieJar: Map<string, string>): string {
  const fromMeta =
    html.match(META_CSRF_RE)?.[1] ?? html.match(META_CSRF_ALT_RE)?.[1];
  if (fromMeta) return fromMeta;

  const fromInput =
    html.match(INPUT_TOKEN_RE)?.[1] ?? html.match(INPUT_TOKEN_ALT_RE)?.[1];
  if (fromInput) return fromInput;

  const fromCookie = decodeXsrfCookie(cookieJar);
  if (fromCookie) return fromCookie;

  throw new Error('CSRF token TicketMaker não encontrado na home');
}

function logMarketingHomeFailure(
  url: string,
  durationMs: number,
  detail: string
): void {
  console.warn(
    `[collect:ticketmaker] marketing home falhou url=${url} durationMs=${durationMs} ${detail}`
  );
}

async function fetchTicketmakerMarketingHome(
  cookieJar: Map<string, string>
): Promise<string> {
  const timeoutMs = ticketmakerMarketingHttpTimeoutMs();
  let lastError: unknown;

  for (const origin of TICKETMAKER_MARKETING_ORIGINS) {
    const url = `${origin}/`;
    const started = Date.now();
    try {
      const response = await ticketmakerFetchResponse(url, {
        method: 'GET',
        headers: { Cookie: serializeCookies(cookieJar) },
        timeoutMs,
      });
      absorbSetCookie(cookieJar, response.headers);
      const durationMs = Date.now() - started;
      if (response.status === 403 || response.status === 503) {
        logMarketingHomeFailure(
          url,
          durationMs,
          `possível WAF/bloqueio status=${response.status}`
        );
      }
      console.info(
        `[collect:ticketmaker] marketing home ok url=${url} status=${response.status} durationMs=${durationMs}`
      );
      return response.text();
    } catch (err: unknown) {
      lastError = err;
      logMarketingHomeFailure(
        url,
        Date.now() - started,
        `err=${describeTicketmakerFetchError(err)}`
      );
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error(describeTicketmakerFetchError(lastError) || 'marketing home indisponível');
}

async function openTicketmakerMarketingSession(): Promise<TicketmakerMarketingSession> {
  const cookieJar = new Map<string, string>();
  const html = await fetchTicketmakerMarketingHome(cookieJar);
  const csrfToken = extractCsrfToken(html, cookieJar);
  return { cookieJar, csrfToken };
}

async function renewTicketmakerMarketingSession(
  session: TicketmakerMarketingSession
): Promise<void> {
  const html = await fetchTicketmakerMarketingHome(session.cookieJar);
  session.csrfToken = extractCsrfToken(html, session.cookieJar);
}

function marketingPostHeaders(session: TicketmakerMarketingSession): Record<string, string> {
  const xsrf = decodeXsrfCookie(session.cookieJar);
  const headers: Record<string, string> = {
    'User-Agent': TICKETMAKER_HTTP_USER_AGENT,
    'Content-Type': 'application/x-www-form-urlencoded',
    Accept: 'text/html,application/json,*/*',
    'X-CSRF-TOKEN': session.csrfToken,
    'X-Requested-With': 'XMLHttpRequest',
    Origin: TICKETMAKER_MARKETING_ORIGIN,
    Referer: `${TICKETMAKER_MARKETING_ORIGIN}/`,
    Cookie: serializeCookies(session.cookieJar),
  };
  if (xsrf) {
    headers['X-XSRF-TOKEN'] = xsrf;
  }
  return headers;
}

async function ticketmakerPostFormOnce(
  path: string,
  body: Record<string, string>,
  session: TicketmakerMarketingSession
): Promise<Response> {
  const formFields = { ...body, _token: session.csrfToken };
  return fetch(`${TICKETMAKER_MARKETING_ORIGIN}${path}`, {
    method: 'POST',
    headers: marketingPostHeaders(session),
    body: new URLSearchParams(formFields).toString(),
    signal: AbortSignal.timeout(ticketmakerHttpTimeoutMs()),
  });
}

async function ticketmakerPostForm(
  path: string,
  body: Record<string, string>,
  session: TicketmakerMarketingSession
): Promise<string> {
  let response = await ticketmakerPostFormOnce(path, body, session);
  absorbSetCookie(session.cookieJar, response.headers);

  if (response.status === 419) {
    await renewTicketmakerMarketingSession(session);
    response = await ticketmakerPostFormOnce(path, body, session);
    absorbSetCookie(session.cookieJar, response.headers);
  }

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

export async function discoverTicketmakerListings(
  options?: DiscoverTicketmakerOptions
): Promise<DiscoverTicketmakerResult> {
  const estado = options?.estado?.trim() || TICKETMAKER_DEFAULT_ESTADO;
  const searchTerms = options?.searchTerms ?? ['Salvador', 'Feira de Santana', 'Feira Santana'];
  const maxPages = Math.max(1, options?.maxPages ?? 1);

  let errors = 0;
  let session: TicketmakerMarketingSession;
  try {
    session = await openTicketmakerMarketingSession();
  } catch (err: unknown) {
    errors += 1;
    const message = describeTicketmakerFetchError(err);
    console.warn(`[collect:ticketmaker] descoberta sessão falhou: ${message}`);
    logTicketmakerIngestError({
      stage: 'discover',
      errorCode: 'discover_session_failed',
      message,
    });
    return { stubs: [], errors };
  }
  const merged = new Map<string, TicketmakerListingStub>();

  try {
    const estadoHtml = await ticketmakerPostForm(
      '/get-eventos-estado',
      { estado },
      session
    );
    mergeStubs(merged, parseTicketmakerListingFragment(estadoHtml));
  } catch (err: unknown) {
    errors += 1;
    const message = err instanceof Error ? err.message : String(err);
    console.warn(`[collect:ticketmaker] descoberta estado=${estado} falhou: ${message}`);
  }

  for (let page = 0; page < maxPages; page += 1) {
    for (const term of searchTerms) {
      try {
        const html = await ticketmakerPostForm('/buscar', { buscar: term }, session);
        mergeStubs(merged, parseTicketmakerListingFragment(html));
      } catch (err: unknown) {
        errors += 1;
        const message = err instanceof Error ? err.message : String(err);
        console.warn(`[collect:ticketmaker] buscar="${term}" falhou: ${message}`);
      }
    }
  }

  return { stubs: [...merged.values()], errors };
}