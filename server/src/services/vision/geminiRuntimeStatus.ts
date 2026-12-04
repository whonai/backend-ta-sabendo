import { GEMINI_VISION_MODEL_DOCS_URL } from './geminiVisionModelCatalog';
import { getGeminiApiKey, resolveGeminiVisionModel } from './geminiEnv';
import {
  getGeminiVisionModelInitSnapshot,
  getResolvedGeminiVisionModelSync,
} from './geminiVisionModelResolve';

export type GeminiRuntimeStatus = {
  configured: boolean;
  blockers: string[];
  visionModel: string;
  visionModelVerified: boolean;
  visionModelSource?: string;
  visionModelDocs: string;
};

export {
  DEFAULT_GEMINI_VISION_MODEL,
  getGeminiApiKey,
  resolveGeminiVisionModel,
} from './geminiEnv';

export function getGeminiVisionModel(): string {
  return getResolvedGeminiVisionModelSync();
}

export function getGeminiRuntimeStatus(): GeminiRuntimeStatus {
  const blockers: string[] = [];
  if (!getGeminiApiKey()) {
    blockers.push('GEMINI_API_KEY ausente (Google AI Studio → API key)');
  }
  const init = getGeminiVisionModelInitSnapshot();
  return {
    configured: blockers.length === 0,
    blockers,
    visionModel: getGeminiVisionModel(),
    visionModelVerified: init?.verified ?? false,
    visionModelSource: init?.source,
    visionModelDocs: GEMINI_VISION_MODEL_DOCS_URL,
  };
}

export function assertGeminiReadyForVision(): void {
  const status = getGeminiRuntimeStatus();
  if (!status.configured) {
    throw new Error(`Gemini não configurado: ${status.blockers.join(' | ')}`);
  }
}