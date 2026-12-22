export const TICKETMAKER_HTTP_USER_AGENT =
  'TaRolandoMotorTicketMaker/1.0 (event-ingest; contact@tarolando.app)';

const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_MARKETING_TIMEOUT_MS = 15_000;
export const TICKETMAKER_HTTP_MAX_ATTEMPTS = 3;

export function ticketmakerHttpTimeoutMs(env: NodeJS.ProcessEnv = process.env): number {
  const raw = Number(env.TICKETMAKER_HTTP_TIMEOUT_MS ?? DEFAULT_TIMEOUT_MS);
  if (!Number.isFinite(raw)) return DEFAULT_TIMEOUT_MS;
  return Math.min(12_000, Math.max(8_000, Math.floor(raw)));
}

/** Home/sessão Laravel costuma demorar mais que páginas de venda — timeout maior com teto relaxado. */
export function ticketmakerMarketingHttpTimeoutMs(env: NodeJS.ProcessEnv = process.env): number {
  const raw = Number(
    env.TICKETMAKER_MARKETING_HTTP_TIMEOUT_MS ??
      env.TICKETMAKER_HTTP_TIMEOUT_MS ??
      DEFAULT_MARKETING_TIMEOUT_MS
  );
  if (!Number.isFinite(raw)) return DEFAULT_MARKETING_TIMEOUT_MS;
  return Math.min(25_000, Math.max(10_000, Math.floor(raw)));
}

export function describeTicketmakerFetchError(err: unknown): string {
  if (!(err instanceof Error)) return String(err);
  const bits = [`${err.name}: ${err.message}`];
  const cause = (err as Error & { cause?: unknown }).cause;
  if (cause !== undefined) {
    bits.push(
      `cause=${cause instanceof Error ? `${cause.name}: ${cause.message}` : String(cause)}`
    );
  }
  return bits.join(' ');
}

function jitterMs(maxMs: number): number {
  return Math.floor(Math.random() * maxMs);
}

function shouldRetryHttpStatus(status: number): boolean {
  return status === 429 || status >= 500;
}

export type TicketmakerFetchInit = RequestInit & {
  timeoutMs?: number;
  maxAttempts?: number;
};

function ticketmakerBackoffMs(attempt: number): number {
  return 200 * 2 ** (attempt - 1) + jitterMs(120);
}

export async function ticketmakerFetchResponse(
  url: string,
  init?: TicketmakerFetchInit
): Promise<Response> {
  const timeoutMs = init?.timeoutMs ?? ticketmakerHttpTimeoutMs();
  const maxAttempts = init?.maxAttempts ?? TICKETMAKER_HTTP_MAX_ATTEMPTS;
  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(url, {
        ...init,
        signal: controller.signal,
        headers: {
          'User-Agent': TICKETMAKER_HTTP_USER_AGENT,
          Accept: 'text/html,application/json,*/*',
          ...(init?.headers ?? {}),
        },
      });
      if (response.status === 404) {
        throw new TicketmakerHttpError(`HTTP 404 em ${url}`, { status: 404, retryable: false });
      }
      if (!response.ok) {
        const retryable = shouldRetryHttpStatus(response.status);
        if (!retryable || attempt >= maxAttempts) {
          throw new TicketmakerHttpError(`HTTP ${response.status} em ${url}`, {
            status: response.status,
            retryable,
          });
        }
        await sleepMs(ticketmakerBackoffMs(attempt));
        continue;
      }
      return response;
    } catch (err: unknown) {
      lastError = err;
      if (err instanceof TicketmakerHttpError && !err.retryable) throw err;
      if (attempt >= maxAttempts) break;
      await sleepMs(ticketmakerBackoffMs(attempt));
    } finally {
      clearTimeout(timer);
    }
  }

  const message =
    describeTicketmakerFetchError(lastError) || `Falha ao buscar ${url}`;
  throw new TicketmakerHttpError(message, { retryable: true });
}

export async function ticketmakerFetchText(
  url: string,
  init?: TicketmakerFetchInit
): Promise<string> {
  const response = await ticketmakerFetchResponse(url, init);
  return response.text();
}

export class TicketmakerHttpError extends Error {
  readonly status?: number;
  readonly retryable: boolean;

  constructor(message: string, options?: { status?: number; retryable?: boolean }) {
    super(message);
    this.name = 'TicketmakerHttpError';
    this.status = options?.status;
    this.retryable = options?.retryable ?? true;
  }
}

export function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}