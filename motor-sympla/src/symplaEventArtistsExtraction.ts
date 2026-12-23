/**
 * Contrato de extração do campo `artists` para eventos Sympla (heurística + referência para LLM).
 * O parser só preenche nomes de bandas/cantores/DJs confirmados como atração.
 */

import {
  extractAttractionNamesFromEventDescription,
  extractAttractionNamesFromEventTitle,
} from './extractAttractionFromEventTitle.js';
import { sanitizeArtistsList } from './sanitizeArtistsList.js';

/** Texto de regras alinhado a prompts Gemini de extração estruturada. */
export const SYMPLA_EVENT_ARTISTS_EXTRACTION_RULES = `Campo artists (array de strings):
- APENAS nomes reais de bandas, cantores, DJs ou atrações artísticas explicitamente confirmadas como atração (line-up, atrações, composição na descrição, ou título no formato show/com/feat/grupo/banda/dj).
- Para eventos sem lineup artístico (parques, eventos infantis, exposições, feiras, palestras, cursos, oficinas, congressos), retorne artists: [].
- NUNCA inclua URLs, endereços, horários, dias da semana, metadados de produção/ingressos ou frases com mais de 4 palavras ou 45 caracteres.
- Separe múltiplos artistas por vírgula mentalmente; no JSON use um item por nome.`;

const NON_ARTISTIC_LINEUP_TOPIC_RE =
  /\b(parque(?:s)?|parquinho|infantil(?:is)?|kids|crian[cç]as?|exposi[cç][aã]o|feira(?:\s+de)?|palestra|workshop|curso[s]?|oficina[s]?|congresso|semin[aá]rio|visita\s+guiada|turismo\s+pedag[oó]gico)\b/iu;

const NON_ARTISTIC_CATEGORIES = new Set([
  'palestras',
  'infantil',
  'cultura',
  'gastronomia',
  'esporte',
]);

function descriptionHasLabeledArtistBlock(description: string): boolean {
  return /\b(?:atra[cç][õo]es?|line-?\s*up|artistas?|bandas?|shows\s*:|shows?\s+com|com)\s*[:–\-]/iu.test(
    description
  );
}

/** Eventos em que não se deve inferir lineup pelo título sozinho. */
export function symplaEventLikelyWithoutArtisticLineup(
  title: string,
  description?: string | null,
  appCategory?: string | null
): boolean {
  const desc = (description || '').trim();
  if (desc && descriptionHasLabeledArtistBlock(desc)) return false;

  const prose = `${title} ${desc}`.toLocaleLowerCase('pt-BR');
  if (NON_ARTISTIC_LINEUP_TOPIC_RE.test(prose)) return true;
  if (appCategory && NON_ARTISTIC_CATEGORIES.has(appCategory)) return true;
  return false;
}

function safeSanitizeArtists(raw: unknown): string[] {
  try {
    return sanitizeArtistsList(raw);
  } catch {
    return [];
  }
}

/** Parser Sympla: título + blocos rotulados na descrição, com sanitização antes do Mongo. */
export function parseSymplaEventArtists(input: {
  title: string;
  description?: string | null;
  appCategory?: string | null;
}): string[] {
  try {
    const title = input.title.trim();
    const description = (input.description || '').trim();
    if (!title && !description) return [];

    if (symplaEventLikelyWithoutArtisticLineup(title, description, input.appCategory ?? null)) {
      const fromLabels = safeSanitizeArtists(
        extractAttractionNamesFromEventDescription(description)
      );
      return fromLabels;
    }

    const fromTitle = extractAttractionNamesFromEventTitle(title);
    const fromDescription = extractAttractionNamesFromEventDescription(description);
    return safeSanitizeArtists([...fromTitle, ...fromDescription]);
  } catch {
    return [];
  }
}