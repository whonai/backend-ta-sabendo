import { getGeminiApiKey, resolveGeminiVisionModel } from './geminiEnv';
import {
  GEMINI_MODELS_LIST_API,
  GEMINI_VISION_MODEL_CANDIDATES,
  GEMINI_VISION_MODEL_DOCS_URL,
  type GeminiVisionModelCandidate,
} from './geminiVisionModelCatalog';

export type GeminiVisionModelInit = {
  model: string;
  source: 'api_list' | 'configured_unverified' | 'default_unverified';
  verified: boolean;
  configuredPreference: string;
  availableGenerateContent: string[];
};

let runtimeModel: string | null = null;
let lastInit: GeminiVisionModelInit | null = null;
let initPromise: Promise<GeminiVisionModelInit> | null = null;

function normalizeModelId(name: string): string {
  return name.replace(/^models\//, '').trim();
}

export function pickVisionModelFromCatalog(
  available: Set<string>,
  configuredPreference: string,
  candidates: readonly string[] = GEMINI_VISION_MODEL_CANDIDATES
): { model: string; verified: boolean; source: GeminiVisionModelInit['source'] } {
  if (available.has(configuredPreference)) {
    return { model: configuredPreference, verified: true, source: 'api_list' };
  }
  for (const id of candidates) {
    if (available.has(id)) {
      return { model: id, verified: true, source: 'api_list' };
    }
  }
  return {
    model: configuredPreference,
    verified: false,
    source: 'default_unverified',
  };
}

export async function fetchGeminiModelsSupportingGenerateContent(
  apiKey: string
): Promise<string[]> {
  const ids: string[] = [];
  let pageToken: string | undefined;

  for (let page = 0; page < 20; page += 1) {
    const url = new URL(GEMINI_MODELS_LIST_API);
    url.searchParams.set('key', apiKey);
    url.searchParams.set('pageSize', '100');
    if (pageToken) url.searchParams.set('pageToken', pageToken);

    const res = await fetch(url.toString());
    const text = await res.text();
    if (!res.ok) {
      throw new Error(`Gemini models.list HTTP ${res.status}: ${text.slice(0, 300)}`);
    }

    const data = JSON.parse(text) as {
      models?: Array<{
        name?: string;
        supportedGenerationMethods?: string[];
      }>;
      nextPageToken?: string;
    };

    for (const m of data.models ?? []) {
      const methods = m.supportedGenerationMethods ?? [];
      if (!methods.includes('generateContent')) continue;
      if (m.name) ids.push(normalizeModelId(m.name));
    }

    pageToken = data.nextPageToken;
    if (!pageToken) break;
  }

  return ids;
}

export async function initializeGeminiVisionModel(): Promise<GeminiVisionModelInit> {
  if (lastInit) return lastInit;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const configuredPreference = resolveGeminiVisionModel();
    const apiKey = getGeminiApiKey();

    if (!apiKey) {
      const init: GeminiVisionModelInit = {
        model: configuredPreference,
        source: 'default_unverified',
        verified: false,
        configuredPreference,
        availableGenerateContent: [],
      };
      lastInit = init;
      runtimeModel = configuredPreference;
      return init;
    }

    try {
      const listed = await fetchGeminiModelsSupportingGenerateContent(apiKey);
      const available = new Set(listed);
      const picked = pickVisionModelFromCatalog(available, configuredPreference);

      if (picked.model !== configuredPreference) {
        // eslint-disable-next-line no-console
        console.warn(
          `[Gemini] Modelo preferido "${configuredPreference}" não está em models.list para esta API key; usando "${picked.model}". Doc: ${GEMINI_VISION_MODEL_DOCS_URL}`
        );
      } else {
        // eslint-disable-next-line no-console
        console.log(`[Gemini] Vision OCR: model=${picked.model} (confirmado via models.list)`);
      }

      const init: GeminiVisionModelInit = {
        model: picked.model,
        source: picked.source,
        verified: picked.verified,
        configuredPreference,
        availableGenerateContent: listed.filter((id) =>
          id.includes('flash') || id.includes('hydrogen')
        ),
      };
      lastInit = init;
      runtimeModel = picked.model;
      return init;
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      // eslint-disable-next-line no-console
      console.warn(`[Gemini] models.list falhou (${message}); usando ${configuredPreference} sem verificação.`);
      const init: GeminiVisionModelInit = {
        model: configuredPreference,
        source: 'configured_unverified',
        verified: false,
        configuredPreference,
        availableGenerateContent: [],
      };
      lastInit = init;
      runtimeModel = configuredPreference;
      return init;
    }
  })();

  return initPromise;
}

export function getGeminiVisionModelInitSnapshot(): GeminiVisionModelInit | null {
  return lastInit;
}

export async function ensureGeminiVisionModelReady(): Promise<string> {
  if (runtimeModel && lastInit?.verified) return runtimeModel;
  const init = await initializeGeminiVisionModel();
  return init.model;
}

export function getResolvedGeminiVisionModelSync(): string {
  return runtimeModel ?? resolveGeminiVisionModel();
}

/** Testes — não usar em produção. */
export function resetGeminiVisionModelRuntimeForTests(): void {
  runtimeModel = null;
  lastInit = null;
  initPromise = null;
}

export function isGeminiVisionModelCandidate(id: string): id is GeminiVisionModelCandidate {
  return (GEMINI_VISION_MODEL_CANDIDATES as readonly string[]).includes(id);
}