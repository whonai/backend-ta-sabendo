/** Normaliza URLs de post/reel do Instagram para coleta Apify (directUrls). */

export type ParsedInstagramPostUrl = {
  canonicalUrl: string;
  shortcode: string;
  /** Quando a URL traz o @ no caminho (ex.: /user/reel/abc/). */
  usernameHint?: string;
};

const POST_PATH = /^\/(?:[^/]+\/)?(?:p|reel|reels)\/([A-Za-z0-9_-]+)/i;

export function parseInstagramPostUrl(raw: string): ParsedInstagramPostUrl | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  let url: URL;
  try {
    const withProto = trimmed.startsWith('http') ? trimmed : `https://${trimmed}`;
    url = new URL(withProto);
  } catch {
    return null;
  }

  if (!url.hostname.replace(/^www\./, '').toLowerCase().includes('instagram.com')) {
    return null;
  }

  const path = url.pathname;
  const match = path.match(POST_PATH);
  if (!match?.[1]) return null;

  const shortcode = match[1];
  const segments = path.split('/').filter(Boolean);
  let usernameHint: string | undefined;
  if (segments.length >= 3) {
    const first = segments[0].replace(/^@/, '').toLowerCase();
    const kind = segments[1].toLowerCase();
    if (first && !['p', 'reel', 'reels'].includes(first) && ['p', 'reel', 'reels'].includes(kind)) {
      usernameHint = first;
    }
  }

  const canonicalPath = path.includes('/reel/') || path.includes('/reels/')
    ? `/reel/${shortcode}/`
    : `/p/${shortcode}/`;
  const canonicalUrl = `https://www.instagram.com${canonicalPath}`;

  return { canonicalUrl, shortcode, usernameHint };
}

export function isInstagramReelUrl(raw: string): boolean {
  const parsed = parseInstagramPostUrl(raw);
  return Boolean(parsed?.canonicalUrl.includes('/reel/'));
}