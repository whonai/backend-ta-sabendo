/** Mesmo limite do Motor Flyer IA (`adminFlyerIa` / upload manual). */
export const FLYER_IMAGE_MAX_BYTES = 12 * 1024 * 1024;

const DEFAULT_FLYER_PERSIST_MAX_EDGE_PX = 1600;
const DEFAULT_FLYER_PERSIST_JPEG_QUALITY = 84;

export function flyerPersistMaxImageEdgePx(): number {
  const raw = Number(process.env.FLYER_PERSIST_MAX_IMAGE_EDGE_PX ?? DEFAULT_FLYER_PERSIST_MAX_EDGE_PX);
  if (!Number.isFinite(raw) || raw < 512) return DEFAULT_FLYER_PERSIST_MAX_EDGE_PX;
  return Math.min(2400, Math.round(raw));
}

/**
 * Reduz JPEG/WebP/PNG antes do data URL no Mongo — Gemini continua recebendo o buffer original.
 */
export async function optimizeFlyerImageBufferForPersist(
  buffer: Buffer,
  mimeTypeHint?: string
): Promise<{ buffer: Buffer; mimeType: string }> {
  const hint = (mimeTypeHint || 'image/jpeg').split(';')[0]!.trim();
  const maxEdge = flyerPersistMaxImageEdgePx();
  const quality = DEFAULT_FLYER_PERSIST_JPEG_QUALITY;

  try {
    const sharpMod = await import('sharp');
    const sharp = sharpMod.default;
    const optimized = await sharp(buffer)
      .rotate()
      .resize({
        width: maxEdge,
        height: maxEdge,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .jpeg({ quality, mozjpeg: true })
      .toBuffer();
    return { buffer: optimized, mimeType: 'image/jpeg' };
  } catch {
    return { buffer, mimeType: hint || 'image/jpeg' };
  }
}

export function mimeTypeFromImagePath(filePath: string): string {
  const lower = filePath.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  return 'image/jpeg';
}

export function assertFlyerImageBufferSize(buffer: Buffer): void {
  if (buffer.length < 64) {
    throw new Error('Imagem inválida ou vazia');
  }
  if (buffer.length > FLYER_IMAGE_MAX_BYTES) {
    throw new Error('Imagem muito grande (máx. ~12 MB)');
  }
}

/** Persistência estável no Mongo — mesmo padrão do upload manual (data URL em `imageUrl`). */
export function flyerImageBufferToDataUrl(buffer: Buffer, mimeType?: string): string {
  assertFlyerImageBufferSize(buffer);
  const mime = (mimeType || 'image/jpeg').trim() || 'image/jpeg';
  return `data:${mime};base64,${buffer.toString('base64')}`;
}