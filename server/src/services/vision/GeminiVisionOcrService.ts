import fs from 'fs/promises';
import path from 'path';
import { OcrResult, OcrService } from '../../instagram/types';
import { assertGeminiReadyForVision, getGeminiApiKey, getGeminiVisionModel } from './geminiRuntimeStatus';

const GEMINI_GENERATE_CONTENT_HOST = 'https://generativelanguage.googleapis.com/v1beta';

const VISION_TRANSCRIPTION_PROMPT = [
  'Você analisa imagens de stories e posts de casas de show e bares em Feira de Santana, Bahia.',
  'Transcreva TODO o texto visível (títulos, datas, horários, preços, artistas, local, regras).',
  'Responda apenas com o texto extraído, em português, sem markdown nem comentários.',
].join(' ');

function mimeTypeForPath(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.png') return 'image/png';
  if (ext === '.webp') return 'image/webp';
  if (ext === '.gif') return 'image/gif';
  return 'image/jpeg';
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

/** Leitura visual via Gemini (substitui Tesseract no fluxo Apify). */
export class GeminiVisionOcrService implements OcrService {
  async extractTextFromImage(imagePath: string): Promise<OcrResult> {
    assertGeminiReadyForVision();
    const apiKey = getGeminiApiKey()!;
    const model = getGeminiVisionModel();
    const abs = path.isAbsolute(imagePath) ? imagePath : path.resolve(imagePath);
    const buf = await fs.readFile(abs);
    const base64 = buf.toString('base64');
    const mimeType = mimeTypeForPath(abs);

    const url = `${GEMINI_GENERATE_CONTENT_HOST}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [
          {
            parts: [
              { text: VISION_TRANSCRIPTION_PROMPT },
              { inline_data: { mime_type: mimeType, data: base64 } },
            ],
          },
        ],
        generationConfig: {
          temperature: 0.2,
          maxOutputTokens: 2048,
        },
      }),
    });

    const text = await res.text();
    if (!res.ok) {
      throw new Error(`Gemini HTTP ${res.status}: ${text.slice(0, 400) || res.statusText}`);
    }

    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error(`Gemini retornou JSON inválido: ${text.slice(0, 200)}`);
    }

    const extracted = extractGeminiText(data);
    if (!extracted) {
      throw new Error('Gemini não retornou texto para a imagem');
    }

    return {
      text: extracted,
      confidence: 85,
      engine: `gemini:${model}`,
    };
  }
}

export function createGeminiVisionOcrService(): OcrService {
  return new GeminiVisionOcrService();
}