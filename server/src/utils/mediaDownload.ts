import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';

export async function ensureDir(dir: string): Promise<void> {
  await fs.mkdir(dir, { recursive: true });
}

const DEFAULT_MEDIA_DOWNLOAD_TIMEOUT_MS = 90_000;

export function mediaDownloadTimeoutMs(): number {
  const raw = Number(process.env.MEDIA_DOWNLOAD_TIMEOUT_MS ?? DEFAULT_MEDIA_DOWNLOAD_TIMEOUT_MS);
  if (!Number.isFinite(raw) || raw < 5_000) return DEFAULT_MEDIA_DOWNLOAD_TIMEOUT_MS;
  return Math.min(300_000, Math.floor(raw));
}

export async function downloadToFile(
  url: string,
  destPath: string,
  options?: { timeoutMs?: number }
): Promise<void> {
  const timeoutMs = options?.timeoutMs ?? mediaDownloadTimeoutMs();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) {
      throw new Error(`Download failed ${res.status} for ${url}`);
    }
    const buf = Buffer.from(await res.arrayBuffer());
    await ensureDir(path.dirname(destPath));
    await fs.writeFile(destPath, buf);
  } catch (err: unknown) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error(`Download timeout (${timeoutMs}ms) for ${url}`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export async function hashFile(filePath: string): Promise<string> {
  const data = await fs.readFile(filePath);
  return crypto.createHash('sha256').update(data).digest('hex');
}

export function hashString(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}
