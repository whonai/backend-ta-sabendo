import path from 'path';
import { OcrResult, OcrService } from '../../instagram/types';
import { assertGeminiReadyForVision, getGeminiApiKey, getGeminiVisionModel } from './geminiRuntimeStatus';
import { ensureGeminiVisionModelReady } from './geminiVisionModelResolve';
import { readImageAsGeminiInlinePart } from './geminiImagePrepare';
import { waitGeminiVisionSlot } from './geminiVisionThrottle';

const GEMINI_GENERATE_CONTENT_HOST = 'https://generativelanguage.googleapis.com/v1beta';

const VISION_TRANSCRIPTION_PROMPT = [
  'Você analisa imagens de stories e posts de casas de show e bares em Feira de Santana, Bahia.',
  'Transcreva TODO o texto visível (títulos, datas, horários, preços, artistas, local, regras).',
  'Responda apenas com o texto extraído, em português, sem markdown nem comentários.',
].join(' ');

const VISION_CAROUSEL_PROMPT = [
  VISION_TRANSCRIPTION_PROMPT,
  'As imagens seguintes são slides do MESMO post (carrossel do Instagram).',
  'Leia todas na ordem e una o texto em uma única transcrição coerente.',
].join(' ');

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function extractGeminiText(payload: unknown): string {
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

async function callGeminiGenerateContent(parts: object[]): Promise<unknown> {
  assertGeminiReadyForVision();
  const apiKey = getGeminiApiKey()!;
  const model = await ensureGeminiVisionModelReady();
  const url = `${GEMINI_GENERATE_CONTENT_HOST}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const body = JSON.stringify({
    contents: [{ parts }],
    generationConfig: {
      temperature: 0.2,
      maxOutputTokens: 4096,
    },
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

async function buildInlineParts(
  imagePaths: string[],
  captionHint?: string
): Promise<object[]> {
  const prompt = imagePaths.length > 1 ? VISION_CAROUSEL_PROMPT : VISION_TRANSCRIPTION_PROMPT;
  const parts: object[] = [{ text: prompt }];
  if (captionHint?.trim()) {
    parts.push({
      text: `Legenda do post no Instagram:\n${captionHint.trim()}`,
    });
  }
  for (const imagePath of imagePaths) {
    const { mimeType, base64 } = await readImageAsGeminiInlinePart(imagePath);
    parts.push({ inline_data: { mime_type: mimeType, data: base64 } });
  }
  return parts;
}

/** Leitura visual via Gemini (substitui Tesseract no fluxo Apify). */
export class GeminiVisionOcrService implements OcrService {
  async extractTextFromImage(imagePath: string): Promise<OcrResult> {
    return this.extractTextFromImages([imagePath]);
  }

  async extractTextFromImages(
    imagePaths: string[],
    options?: { captionHint?: string }
  ): Promise<OcrResult> {
    if (imagePaths.length === 0) {
      throw new Error('extractTextFromImages: nenhuma imagem');
    }

    const normalized = imagePaths.map((p) =>
      path.isAbsolute(p) ? p : path.resolve(p)
    );
    const parts = await buildInlineParts(normalized, options?.captionHint);
    const data = await callGeminiGenerateContent(parts);
    const extracted = extractGeminiText(data);
    if (!extracted) {
      throw new Error('Gemini não retornou texto para a(s) imagem(ns)');
    }

    const model = getGeminiVisionModel();
    return {
      text: extracted,
      confidence: 85,
      engine: `gemini:${model}${normalized.length > 1 ? `:carousel_${normalized.length}` : ''}`,
    };
  }
}

export function createGeminiVisionOcrService(): OcrService {
  return new GeminiVisionOcrService();
}