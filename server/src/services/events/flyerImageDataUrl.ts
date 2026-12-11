/** Mesmo limite do Motor Flyer IA (`adminFlyerIa` / upload manual). */
export const FLYER_IMAGE_MAX_BYTES = 12 * 1024 * 1024;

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