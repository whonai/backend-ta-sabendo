import { assertGeminiReadyForVision, getGeminiApiKey } from './geminiRuntimeStatus';
import { ensureGeminiVisionModelReady } from './geminiVisionModelResolve';
import { waitGeminiVisionSlot } from './geminiVisionThrottle';

const GEMINI_GENERATE_CONTENT_HOST = 'https://generativelanguage.googleapis.com/v1beta';

const GEMINI_HTTP_RETRY_BACKOFF_MS = [2_000, 5_000, 10_000] as const;
const GEMINI_MAX_HTTP_ATTEMPTS = 3;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function isGeminiRetriableHttpStatus(status: number): boolean {
  return status === 429 || status === 503 || status === 500 || status === 502;
}

export function geminiHttpRetryDelayMs(attemptIndex: number): number {
  const idx = Math.max(0, Math.min(attemptIndex, GEMINI_HTTP_RETRY_BACKOFF_MS.length - 1));
  return GEMINI_HTTP_RETRY_BACKOFF_MS[idx]!;
}

export function extractGeminiResponseText(payload: unknown): string {
  if (!payload || typeof payload !== 'object') return '';
  const candidates = (payload as { candidates?: unknown[] }).candidates;
  if (!Array.isArray(candidates) || candidates.length === 0) return '';
  const parts = (candidates[0] as { content?: { parts?: unknown[] } })?.content?.parts;
  if (!Array.isArray(parts)) return '';
  return parts
    .map((p) => {
      if (!p || typeof p !== 'object') return '';
      return String((p as { text?: string }).text ?? '').trim();
    })
    .filter(Boolean)
    .join('\n')
    .trim();
}

export type GeminiGenerationConfig = {
  temperature?: number;
  maxOutputTokens?: number;
  responseMimeType?: string;
  responseSchema?: Record<string, unknown>;
};

export type GeminiGoogleSearchTool = {
  google_search?: Record<string, never>;
};

export type GeminiGenerateContentOptions = {
  generationConfig?: GeminiGenerationConfig;
  /** Coleta Instagram: fila ~5,5s. Flyer IA manual: sem espera artificial. */
  throttleMode?: 'batch' | 'interactive';
  /** Grounding (ex.: confirmar endereço / município). */
  tools?: GeminiGoogleSearchTool[];
  /** Modelo explícito (ex.: gemini-2.5-flash-lite para enrichment textual). */
  model?: string;
};

export async function geminiGenerateContent(
  parts: object[],
  options?: GeminiGenerateContentOptions
): Promise<unknown> {
  assertGeminiReadyForVision();
  const apiKey = getGeminiApiKey()!;
  const model =
    options?.model?.trim() || (await ensureGeminiVisionModelReady());
  const url = `${GEMINI_GENERATE_CONTENT_HOST}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const generationConfig: GeminiGenerationConfig = {
    temperature: 0.15,
    maxOutputTokens: 8192,
    ...options?.generationConfig,
  };

  const body = JSON.stringify({
    contents: [{ parts }],
    generationConfig,
    ...(options?.tools && options.tools.length > 0 ? { tools: options.tools } : {}),
  });

  const GEMINI_FETCH_TIMEOUT_MS = 90_000;

  const fetchOnce = async (): Promise<Response> => {
    if (options?.throttleMode !== 'interactive') {
      await waitGeminiVisionSlot();
    }
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), GEMINI_FETCH_TIMEOUT_MS);
    try {
      return await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timeoutId);
    }
  };

  const fetchWithNetworkRetry = async (): Promise<Response> => {
    const MAX_NETWORK_ATTEMPTS = 3;
    let lastNetworkError: unknown;
    for (let networkTry = 1; networkTry <= MAX_NETWORK_ATTEMPTS; networkTry += 1) {
      try {
        return await fetchOnce();
      } catch (err: unknown) {
        lastNetworkError = err;
        const name = err instanceof Error ? err.name : '';
        const msg = err instanceof Error ? err.message : String(err);
        const retriable =
          name === 'AbortError' ||
          msg.toLowerCase().includes('fetch failed') ||
          msg.toLowerCase().includes('network');
        // eslint-disable-next-line no-console
        console.warn(
          `[Gemini] rede ${networkTry}/${MAX_NETWORK_ATTEMPTS} (${msg})${
            retriable && networkTry < MAX_NETWORK_ATTEMPTS ? ' — retry' : ''
          }`
        );
        if (!retriable || networkTry === MAX_NETWORK_ATTEMPTS) {
          throw new Error(
            `Gemini: falha de rede ao contactar a API (${msg}). Tente de novo em instantes.`
          );
        }
        await sleep(2_000 * networkTry);
      }
    }
    const msg =
      lastNetworkError instanceof Error
        ? lastNetworkError.message
        : String(lastNetworkError ?? 'fetch failed');
    throw new Error(`Gemini: falha de rede (${msg}).`);
  };

  let lastHttpError = '';
  for (let httpTry = 1; httpTry <= GEMINI_MAX_HTTP_ATTEMPTS; httpTry += 1) {
    const res = await fetchWithNetworkRetry();
    const text = await res.text();

    if (res.ok) {
      try {
        return JSON.parse(text);
      } catch {
        throw new Error(`Gemini retornou JSON inválido: ${text.slice(0, 200)}`);
      }
    }

    lastHttpError = `Gemini HTTP ${res.status}: ${text.slice(0, 400) || res.statusText}`;

    if (isGeminiRetriableHttpStatus(res.status) && httpTry < GEMINI_MAX_HTTP_ATTEMPTS) {
      const waitMs = geminiHttpRetryDelayMs(httpTry - 1);
      // eslint-disable-next-line no-console
      console.warn(
        `[Gemini] HTTP ${res.status} — tentativa ${httpTry}/${GEMINI_MAX_HTTP_ATTEMPTS}, aguardando ${waitMs}ms`
      );
      await sleep(waitMs);
      continue;
    }

    throw new Error(lastHttpError);
  }

  throw new Error(lastHttpError || 'Gemini: falha HTTP após tentativas');
}