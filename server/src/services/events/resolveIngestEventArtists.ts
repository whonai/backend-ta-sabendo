import { getGeminiApiKey } from '../vision/geminiRuntimeStatus';
import { extractAttractionNamesFromEventTitleAndDescription } from '../../utils/extractAttractionNamesFromEventText';
import { normalizeEventArtistsFromValues } from '../../utils/normalizeEventArtists';
import { extractEventArtistsAndCategoryWithGemini } from './extractArtistsWithGemini';

const ARTIST_METADATA_MARKERS_RE =
  /\b(?:hor[aá]rio|abertura|local:|endere[cç]o|ingresso|open\s*bar|classifica[cç][aã]o|vendas|whatsapp|wa\.me|data:|cidade:|estilo\s+do\s+evento)\b|https?:\/\//iu;

function normalizeCompareKey(value: string): string {
  return value.trim().toLocaleLowerCase('pt-BR').replace(/\s+/g, ' ');
}

/** Remove itens idênticos ao título ou ao nome do local (comparação simples). */
export function rejectArtistsMatchingTitleOrVenue(
  artists: string[],
  title: string,
  venueName?: string | null
): string[] {
  const banned = new Set<string>();
  const titleKey = normalizeCompareKey(title);
  if (titleKey.length >= 2) banned.add(titleKey);
  const venueKey = normalizeCompareKey(String(venueName ?? ''));
  if (venueKey.length >= 2) banned.add(venueKey);
  return artists.filter((name) => !banned.has(normalizeCompareKey(name)));
}

export function coerceArtistsCandidateList(rawArtists: unknown): string[] {
  if (Array.isArray(rawArtists)) {
    return rawArtists
      .filter((x): x is string => typeof x === 'string')
      .map((s) => s.replace(/\s+/g, ' ').trim())
      .filter(Boolean);
  }
  if (typeof rawArtists === 'string' && rawArtists.trim()) {
    return [rawArtists.replace(/\s+/g, ' ').trim()];
  }
  return [];
}

/** Texto longo, frase ou metadados → preferir Gemini na ingestão. */
export function shouldExtractArtistsWithGemini(
  rawArtists: unknown,
  description: string
): boolean {
  const desc = description.trim();
  if (!desc) return false;

  const list = coerceArtistsCandidateList(rawArtists);
  if (list.length === 0) return true;

  for (const item of list) {
    if (item.length > 50) return true;
    if (item.split(/\s+/).filter(Boolean).length > 4) return true;
    if (ARTIST_METADATA_MARKERS_RE.test(item)) return true;
  }
  return false;
}

export type ResolveIngestEventArtistsInput = {
  title: string;
  description: string;
  venueName?: string | null;
  /** Candidatos heurísticos (regex); usados para decidir Gemini e como fallback curto. */
  rawArtists?: unknown;
  /** Quando true, não chama regex — só usa rawArtists explícito (reprocessamento). */
  rawArtistsOnly?: boolean;
  /** Reprocessamento: sempre chama Gemini (artists + category) se houver API key. */
  forceGeminiEnrichment?: boolean;
};

export type ResolveIngestEventArtistsResult = {
  artists: string[] | undefined;
  categorySlug?: string;
  geminiUsed: boolean;
};

function finalizeArtists(
  names: string[],
  input: ResolveIngestEventArtistsInput
): string[] | undefined {
  const guarded = rejectArtistsMatchingTitleOrVenue(names, input.title, input.venueName);
  const normalized = normalizeEventArtistsFromValues(guarded, undefined, {
    venueName: input.venueName ?? undefined,
  });
  return normalized;
}

export async function resolveIngestEventArtists(
  input: ResolveIngestEventArtistsInput
): Promise<ResolveIngestEventArtistsResult> {
  const title = input.title.trim();
  const description = input.description.trim();

  const heuristicRaw = input.rawArtistsOnly
    ? coerceArtistsCandidateList(input.rawArtists)
    : input.rawArtists != null && coerceArtistsCandidateList(input.rawArtists).length > 0
      ? coerceArtistsCandidateList(input.rawArtists)
      : extractAttractionNamesFromEventTitleAndDescription(title, description);

  const needsGemini =
    input.forceGeminiEnrichment === true ||
    shouldExtractArtistsWithGemini(heuristicRaw, description);

  if (!needsGemini) {
    return {
      artists: finalizeArtists(heuristicRaw, input),
      geminiUsed: false,
    };
  }

  if (!getGeminiApiKey()) {
    return {
      artists: finalizeArtists(heuristicRaw, input),
      geminiUsed: false,
    };
  }

  try {
    const fromGemini = await extractEventArtistsAndCategoryWithGemini(
      title,
      description,
      heuristicRaw
    );
    const artists = finalizeArtists(fromGemini.artists, input);
    return {
      artists,
      categorySlug: fromGemini.categorySlug,
      geminiUsed: true,
    };
  } catch {
    return {
      artists: finalizeArtists(heuristicRaw, input),
      geminiUsed: false,
    };
  }
}
