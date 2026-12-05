import { assertGeminiReadyForVision, getGeminiApiKey } from './geminiRuntimeStatus';
import { ensureGeminiVisionModelReady } from './geminiVisionModelResolve';
import { waitGeminiVisionSlot } from './geminiVisionThrottle';

const GEMINI_GENERATE_CONTENT_HOST = 'https://generativelanguage.googleapis.com/v1beta';

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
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

export async function geminiGenerateContent(
  parts: object[],
  options?: { generationConfig?: GeminiGenerationConfig }
): Promise<unknown> {
  assertGeminiReadyForVision();
  const apiKey = getGeminiApiKey()!;
  const model = await ensureGeminiVisionModelReady();
  const url = `${GEMINI_GENERATE_CONTENT_HOST}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const generationConfig: GeminiGenerationConfig = {
    temperature: 0.15,
    maxOutputTokens: 8192,
    ...options?.generationConfig,
  };

  const body = JSON.stringify({
    contents: [{ parts }],
    generationConfig,
  });

  const attempt = async (): Promise<Response> => {
    await waitGeminiVisionSlot();
    return fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
    });
  };

  let res = await attempt();
  if (res.status === 429) {
    // eslint-disable-next-line no-console
    console.warn('[Gemini] HTTP 429 — aguardando 15s e tentando de novo (RPM free tier)');
    await sleep(15_000);
    res = await attempt();
  }

  const text = await res.text();
  if (!res.ok) {
    throw new Error(`Gemini HTTP ${res.status}: ${text.slice(0, 400) || res.statusText}`);
  }

  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`Gemini retornou JSON inválido: ${text.slice(0, 200)}`);
  }
}