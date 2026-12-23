const ACCEPTED_PROTOCOLS = new Set(['http:', 'https:']);

/** URL http(s) com host — adequada para links de post Sympla/Instagram/etc. */
export function isValidHttpUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (trimmed.length < 8 || trimmed.length > 2048) return false;
  try {
    const url = new URL(trimmed);
    if (!ACCEPTED_PROTOCOLS.has(url.protocol)) return false;
    return Boolean(url.hostname?.replace(/\./g, '').length);
  } catch {
    return false;
  }
}

export function normalizeHttpUrl(raw: string): string {
  return raw.trim();
}