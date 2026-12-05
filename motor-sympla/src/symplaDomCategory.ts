import type { Page } from 'playwright';

export async function readSymplaCategoryFromDom(page: Page): Promise<string | null> {
  return page.evaluate(() => {
    const clean = (s: string | null | undefined) => s?.replace(/\s+/g, ' ').trim() || '';

    const breadcrumbSelectors = [
      'nav[aria-label*="readcrumb"] a',
      'nav[aria-label*="Breadcrumb"] a',
      '[class*="breadcrumb" i] a',
      'ol.breadcrumb a',
    ];
    for (const sel of breadcrumbSelectors) {
      const links = Array.from(document.querySelectorAll(sel))
        .map((el) => clean(el.textContent))
        .filter((t) => t.length > 1 && !/^sympla$/i.test(t) && !/^home$/i.test(t));
      if (links.length >= 2) {
        const candidate = links[links.length - 1];
        if (candidate && !/evento/i.test(candidate)) return candidate;
      }
    }

    const tagSelectors = [
      '[data-testid*="category" i]',
      '[class*="Category" i]',
      '[class*="category-tag" i]',
      'a[href*="/eventos/"][href*="categoria"]',
    ];
    for (const sel of tagSelectors) {
      const el = document.querySelector(sel);
      const text = clean(el?.textContent);
      if (text.length > 2 && text.length < 80) return text;
    }

    const meta = document.querySelector('meta[property="product:category"]')?.getAttribute('content');
    if (meta && meta.trim()) return meta.trim();

    return null;
  });
}