import fs from 'fs/promises';
import path from 'path';

const DEFAULT_MAX_EDGE_PX = 1024;

export function getGeminiMaxImageEdgePx(): number {
  const raw = Number(process.env.GEMINI_MAX_IMAGE_EDGE_PX ?? DEFAULT_MAX_EDGE_PX);
  if (!Number.isFinite(raw) || raw < 256) return DEFAULT_MAX_EDGE_PX;
  return Math.min(2048, Math.round(raw));
}

function mimeTypeForPath(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.png') return 'image/png';
  if (ext === '.webp') return 'image/webp';
  if (ext === '.gif') return 'image/gif';
  return 'image/jpeg';
}

/**
 * Reduz imagem para caber em maxEdge (ponto2) antes do Gemini.
 * Requer `sharp` instalado; se falhar, envia o arquivo original.
 */
export async function readImageAsGeminiInlinePart(
  imagePath: string
): Promise<{ mimeType: string; base64: string }> {
  const abs = path.isAbsolute(imagePath) ? imagePath : path.resolve(imagePath);
  const maxEdge = getGeminiMaxImageEdgePx();

  try {
    const sharpMod = await import('sharp');
    const sharp = sharpMod.default;
    const pipeline = sharp(abs).rotate().resize({
      width: maxEdge,
      height: maxEdge,
      fit: 'inside',
      withoutEnlargement: true,
    });
    const { data } = await pipeline.jpeg({ quality: 82, mozjpeg: true }).toBuffer({
      resolveWithObject: true,
    });
    return { mimeType: 'image/jpeg', base64: data.toString('base64') };
  } catch {
    const buf = await fs.readFile(abs);
    return { mimeType: mimeTypeForPath(abs), base64: buf.toString('base64') };
  }
}

/** Reduz buffer em memória (upload admin Flyer IA, paste). */
export async function bufferAsGeminiInlinePart(
  input: Buffer,
  mimeTypeHint?: string
): Promise<{ mimeType: string; base64: string }> {
  const maxEdge = getGeminiMaxImageEdgePx();
  const hint = (mimeTypeHint || 'image/jpeg').split(';')[0]!.trim();

  try {
    const sharpMod = await import('sharp');
    const sharp = sharpMod.default;
    const { data } = await sharp(input)
      .rotate()
      .resize({
        width: maxEdge,
        height: maxEdge,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .jpeg({ quality: 82, mozjpeg: true })
      .toBuffer({ resolveWithObject: true });
    return { mimeType: 'image/jpeg', base64: data.toString('base64') };
  } catch {
    return { mimeType: hint || 'image/jpeg', base64: input.toString('base64') };
  }
}