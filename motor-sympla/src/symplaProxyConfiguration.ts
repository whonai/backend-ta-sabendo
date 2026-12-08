import { ProxyConfiguration } from 'crawlee';
import { parseProxyUrlsFromEnv } from './symplaProxyUrlsEnv.js';

export { parseProxyUrlsFromEnv } from './symplaProxyUrlsEnv.js';

export function resolveSymplaProxyConfiguration(
  env: NodeJS.ProcessEnv = process.env
): ProxyConfiguration | undefined {
  const proxyUrls = parseProxyUrlsFromEnv(env);
  if (proxyUrls.length === 0) return undefined;
  return new ProxyConfiguration({ proxyUrls });
}