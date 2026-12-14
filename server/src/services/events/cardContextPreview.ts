import { sanitizeEventDescription, sanitizeEventTitle } from '../../utils/sanitizePublicEventText';

const CARD_CONTEXT_PREVIEW_MAX_LEN = 120;

function normalizeCompare(text: string): string {
  return text.trim().toLocaleLowerCase('pt-BR').replace(/\s+/g, ' ');
}

/** Trecho curto sanitizado para a segunda linha do card quando não há artista. */
export function buildCardContextPreview(
  rawDescription: string | undefined | null,
  rawTitle: string
): string | undefined {
  const title = sanitizeEventTitle(String(rawTitle || '').trim());
  const description = sanitizeEventDescription(String(rawDescription || ''), title).trim();
  if (!description) return undefined;

  const firstLine =
    description
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find((line) => line.length >= 8) ?? description;

  const line = firstLine.replace(/\s+/g, ' ').trim();
  if (line.length < 8) return undefined;

  const lineKey = normalizeCompare(line);
  const titleKey = normalizeCompare(title);
  if (lineKey === titleKey) return undefined;
  if (titleKey.length >= 12 && lineKey.startsWith(titleKey)) return undefined;

  if (line.length <= CARD_CONTEXT_PREVIEW_MAX_LEN) return line;
  return `${line.slice(0, CARD_CONTEXT_PREVIEW_MAX_LEN - 1).trim()}…`;
}