import type { CorsOptions } from 'cors';

const DEFAULT_ORIGINS = 'http://localhost:3000,http://localhost:3002';

/** Deploys na Vercel (preview e production) — evita Load failed quando CORS_ORIGINS está desatualizado. */
const VERCEL_ORIGIN_RE = /^https:\/\/[a-z0-9][a-z0-9-]*\.vercel\.app$/i;

function parseOriginList(raw: string | undefined): string[] {
  return (raw || DEFAULT_ORIGINS)
    .split(',')
    .map((s) => s.trim().replace(/\/$/, ''))
    .filter(Boolean);
}

export function buildCorsOriginDelegate(): CorsOptions['origin'] {
  const allowlist = new Set(parseOriginList(process.env.CORS_ORIGINS));

  const frontend = (process.env.FRONTEND_URL || '').trim().replace(/\/$/, '');
  if (frontend) allowlist.add(frontend);

  const allowVercel = process.env.CORS_ALLOW_VERCEL !== 'false';

  return (origin, callback) => {
    if (!origin) {
      callback(null, true);
      return;
    }
    const normalized = origin.replace(/\/$/, '');
    if (allowlist.has(normalized)) {
      callback(null, true);
      return;
    }
    if (allowVercel && VERCEL_ORIGIN_RE.test(normalized)) {
      callback(null, true);
      return;
    }
    callback(new Error(`CORS bloqueou origem: ${normalized}`));
  };
}