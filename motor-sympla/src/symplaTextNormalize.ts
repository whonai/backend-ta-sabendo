/** Texto em minúsculas sem acentos, para match de título e categoria. */
export function normalizeSymplaMatchText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}