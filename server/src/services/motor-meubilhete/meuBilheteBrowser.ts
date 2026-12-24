import type { MeuBilheteSiteConfig } from './meuBilheteHttp';
import type { MeuBilhetePublicEventRaw } from './parseMeuBilhetePublicApi';

/**
 * Fallback Playwright: reexecuta o mesmo endpoint `/event/public` no contexto do browser
 * quando o fetch direto à API falha (WAF/bloqueio). Não é usado quando a API responde.
 */
export async function meuBilheteBrowserFetchPublicEvents(
  creds: MeuBilheteSiteConfig
): Promise<MeuBilhetePublicEventRaw[]> {
  const { chromium } = await import('playwright');
  const browser = await chromium.launch({
    headless: process.env.MEUBILHETE_HEADLESS?.trim() !== 'false',
  });
  try {
    const page = await browser.newPage();
    await page.goto(creds.site, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    const rows = await page.evaluate(
      async ({ apiBaseUrl, apiAccessToken, apiAccessPdv, apiCompanyId }) => {
        const response = await fetch(`${apiBaseUrl.replace(/\/$/, '')}/event/public`, {
          headers: {
            'x-access-token': apiAccessToken,
            'x-access-pdv': apiAccessPdv,
            'x-company-id': apiCompanyId,
            Accept: 'application/json',
          },
        });
        if (!response.ok) {
          throw new Error(`browser API ${response.status}`);
        }
        const json = await response.json();
        return json?.result ?? json;
      },
      {
        apiBaseUrl: creds.apiBaseUrl,
        apiAccessToken: creds.apiAccessToken,
        apiAccessPdv: creds.apiAccessPdv,
        apiCompanyId: creds.apiCompanyId,
      }
    );
    return Array.isArray(rows) ? (rows as MeuBilhetePublicEventRaw[]) : [];
  } finally {
    await browser.close().catch(() => undefined);
  }
}