import type { Page, Response } from 'playwright';

export type SymplaBlockCheck = {
  blocked: boolean;
  reason: string;
};

export async function detectSymplaBlock(
  page: Page,
  response?: Response | null
): Promise<SymplaBlockCheck> {
  const status = response?.status();
  if (status === 403) {
    return { blocked: true, reason: 'HTTP 403 — acesso negado (WAF/Cloudflare)' };
  }
  if (status === 429) {
    return { blocked: true, reason: 'HTTP 429 — rate limit Sympla' };
  }

  const title = (await page.title()).trim();
  if (/just a moment|attention required|access denied|please wait|cloudflare/i.test(title)) {
    return { blocked: true, reason: `Título de bloqueio: "${title}"` };
  }

  const body = ((await page.textContent('body')) ?? '').slice(0, 8000);
  if (
    /cf-browser-verification|challenge-platform|checking your browser|turnstile|hcaptcha/i.test(body)
  ) {
    return { blocked: true, reason: 'Corpo da página indica desafio Cloudflare/captcha' };
  }

  return { blocked: false, reason: '' };
}
