import {
  resolveIngestEventArtists,
  type ResolveIngestEventArtistsInput,
} from './resolveIngestEventArtists';

export async function attachResolvedArtistsToEventDraft(
  draft: Record<string, unknown>,
  options?: {
    symplaAppCategory?: string | null;
    rawArtists?: unknown;
    rawArtistsOnly?: boolean;
    forceGeminiEnrichment?: boolean;
  }
): Promise<{ geminiUsed: boolean }> {
  const title = String(draft.title || '');
  const description = String(draft.description || '');
  const venueName =
    typeof draft.venueName === 'string' ? draft.venueName : undefined;

  let rawArtists = options?.rawArtists;
  if (rawArtists === undefined && options?.symplaAppCategory !== undefined) {
    const { parseSymplaEventArtists } = await import('@ta-rolando/motor-sympla');
    rawArtists = parseSymplaEventArtists({
      title,
      description,
      appCategory: options.symplaAppCategory,
    });
  }

  const input: ResolveIngestEventArtistsInput = {
    title,
    description,
    venueName,
    rawArtists,
    rawArtistsOnly: options?.rawArtistsOnly,
    forceGeminiEnrichment: options?.forceGeminiEnrichment,
  };

  const { artists, categorySlug, geminiUsed } = await resolveIngestEventArtists(input);
  if (artists?.length) {
    draft.artists = artists;
  } else {
    delete draft.artists;
  }
  if (categorySlug) {
    draft.category = categorySlug;
  }
  return { geminiUsed };
}