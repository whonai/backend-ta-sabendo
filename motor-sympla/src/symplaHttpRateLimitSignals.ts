import { looksLikeSymplaListingApi } from './symplaListingApiCapture.js';

const STATIC_ASSET = /\.(js|css|png|jpe?g|gif|webp|svg|woff2?|ico|ttf|map)(\?|$)/i;

/** Respostas que contam para o circuit breaker (evita 429 em CDN/analytics no scroll). */
export function shouldTrackSymplaRateLimitResponse(url: string, contentType = ''): boolean {
  if (!/sympla\.com(\.br)?/i.test(url)) return false;
  if (STATIC_ASSET.test(url)) return false;
  if (looksLikeSymplaListingApi(url, contentType)) return true;
  const lower = url.toLowerCase();
  if (/\/eventos?\//i.test(lower) || /\/evento\//i.test(lower)) return true;
  if (/discovery-bff|algolia|\/search\//i.test(lower)) return true;
  return false;
}