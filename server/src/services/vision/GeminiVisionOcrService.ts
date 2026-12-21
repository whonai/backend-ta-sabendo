import path from 'path';
import { OcrResult, OcrService } from '../../instagram/types';
import { getGeminiVisionModel } from './geminiRuntimeStatus';
import { readImageAsGeminiInlinePart } from './geminiImagePrepare';
import { geminiGenerateContent, extractGeminiResponseText } from './geminiGenerateContent';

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

const VISION_REEL_FRAMES_PROMPT = [
  VISION_TRANSCRIPTION_PROMPT,
  'As imagens seguintes são quadros diferentes do MESMO reel (vídeo do Instagram), em ordem cronológica.',
  'Alguns quadros podem repetir informação — una todo o texto visível sem duplicar linhas idênticas.',
].join(' ');

async function buildInlineParts(
  imagePaths: string[],
  options?: { captionHint?: string; multiImageKind?: 'carousel' | 'reel' }
): Promise<object[]> {
  const captionHint = options?.captionHint;
  let prompt = VISION_TRANSCRIPTION_PROMPT;
  if (imagePaths.length > 1) {
    prompt = options?.multiImageKind === 'reel' ? VISION_REEL_FRAMES_PROMPT : VISION_CAROUSEL_PROMPT;
  }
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
  async extractTextFromImage(
    imagePath: string,
    options?: { captionHint?: string }
  ): Promise<OcrResult> {
    return this.extractTextFromImages([imagePath], options);
  }

  async extractTextFromImages(
    imagePaths: string[],
    options?: { captionHint?: string; multiImageKind?: 'carousel' | 'reel' }
  ): Promise<OcrResult> {
    if (imagePaths.length === 0) {
      throw new Error('extractTextFromImages: nenhuma imagem');
    }

    const normalized = imagePaths.map((p) =>
      path.isAbsolute(p) ? p : path.resolve(p)
    );
    const parts = await buildInlineParts(normalized, options);
    const data = await geminiGenerateContent(parts);
    const extracted = extractGeminiResponseText(data);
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