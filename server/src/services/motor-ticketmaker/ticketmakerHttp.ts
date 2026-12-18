export const TICKETMAKER_HTTP_USER_AGENT =
  'TaRolandoMotorTicketMaker/1.0 (event-ingest; contact@tarolando.app)';

const DEFAULT_TIMEOUT_MS = 10_000;
const MAX_ATTEMPTS = 3;

export function ticketmakerHttpTimeoutMs(env: NodeJS.ProcessEnv = process.env): number {
  const raw = Number(env.TICKETMAKER_HTTP_TIMEOUT_MS ?? DEFAULT_TIMEOUT_MS);
  if (!Number.isFinite(raw)) return DEFAULT_TIMEOUT_MS;
  return Math.min(12_000, Math.max(8_000, Math.floor(raw)));
}

function jitterMs(maxMs: number): number {
  return Math.floor(Math.random() * maxMs);
}

function shouldRetryHttpStatus(status: number): boolean {
  return status === 429 || status >= 500;
}

export async function ticketmakerFetchText(
  url: string,
  init?: RequestInit & { timeoutMs?: number }
): Promise<string> {
  const timeoutMs = init?.timeoutMs ?? ticketmakerHttpTimeoutMs();
  let lastError: unknown;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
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
        if (!retryable || attempt >= MAX_ATTEMPTS) {
          throw new TicketmakerHttpError(`HTTP ${response.status} em ${url}`, {
            status: response.status,
            retryable,
          });
        }
        await sleepMs(200 * 2 ** (attempt - 1) + jitterMs(120));
        continue;
      }
      return await response.text();
    } catch (err: unknown) {
      lastError = err;
      if (err instanceof TicketmakerHttpError && !err.retryable) throw err;
      if (attempt >= MAX_ATTEMPTS) break;
      await sleepMs(200 * 2 ** (attempt - 1) + jitterMs(120));
    } finally {
      clearTimeout(timer);
    }
  }

  const message = lastError instanceof Error ? lastError.message : String(lastError);
  throw new TicketmakerHttpError(message || `Falha ao buscar ${url}`, { retryable: true });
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