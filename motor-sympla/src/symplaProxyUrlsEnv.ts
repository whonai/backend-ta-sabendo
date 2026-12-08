export const ENV_SYMPLA_PROXY_URLS = 'PROXY_URLS';

/** URLs separadas por vírgula ou espaço (`http://user:pass@host:port`). */
export function parseProxyUrlsFromEnv(env: NodeJS.ProcessEnv = process.env): string[] {
  const raw = env[ENV_SYMPLA_PROXY_URLS]?.trim();
  if (!raw) return [];
  return raw
    .split(/[\s,]+/)
    .map((part) => part.trim())
    .filter(Boolean);
}