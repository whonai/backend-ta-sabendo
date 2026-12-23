const PIDA_VIEWS_SUFFIX = /\s*\d[\d.]*\s*visualiza[cç][oõ]es?/gi;

export function stripPidaViewsSuffix(raw: string): string {
  return raw.replace(PIDA_VIEWS_SUFFIX, '').replace(/\s+/g, ' ').trim();
}