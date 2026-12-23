import { getGeminiApiKey } from '../vision/geminiRuntimeStatus';
import {
  extractTicketmakerArtistsFromDescriptionWithGemini,
  extractTicketmakerArtistsFromFlyerWithGemini,
} from './ticketmakerGeminiArtistsExtraction';
import { fetchTicketmakerFlyerImageBuffer } from './ticketmakerFetchFlyerImage';
import { logTicketmakerIngestError } from './ticketmakerIngestLog';

export const TICKETMAKER_ARTISTS_REVIEW_REASON =
  'Line-up não identificado automaticamente (TicketMaker — revisar descrição ou flyer).';

export type TicketmakerResolvedArtists = {
  artists: string[];
  needsArtistReview: boolean;
  geminiUsed: boolean;
};

function skipGeminiArtistsFromEnv(env: NodeJS.ProcessEnv = process.env): boolean {
  const raw = env.TICKETMAKER_SKIP_GEMINI_ARTISTS?.trim().toLowerCase();
  return raw === '1' || raw === 'true' || raw === 'yes';
}

export async function resolveTicketmakerEventArtists(input: {
  externalId?: string;
  sourceUrl?: string;
  title: string;
  description: string;
  imageUrl?: string;
  env?: NodeJS.ProcessEnv;
}): Promise<TicketmakerResolvedArtists> {
  const env = input.env ?? process.env;
  const title = input.title.trim();
  const description = input.description.trim();

  if (skipGeminiArtistsFromEnv(env)) {
    return { artists: [], needsArtistReview: true, geminiUsed: false };
  }

  if (!getGeminiApiKey()) {
    return { artists: [], needsArtistReview: true, geminiUsed: false };
  }

  let fromText: string[] = [];
  try {
    fromText = await extractTicketmakerArtistsFromDescriptionWithGemini({
      title,
      description,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    logTicketmakerIngestError({
      stage: 'map',
      errorCode: 'gemini_artists_text_failed',
      externalId: input.externalId,
      sourceUrl: input.sourceUrl,
      message,
    });
  }

  if (fromText.length > 0) {
    return { artists: fromText, needsArtistReview: false, geminiUsed: true };
  }

  const imageUrl = input.imageUrl?.trim();
  if (!imageUrl) {
    return { artists: [], needsArtistReview: true, geminiUsed: true };
  }

  const flyerBuffer = await fetchTicketmakerFlyerImageBuffer(imageUrl);
  if (!flyerBuffer) {
    return { artists: [], needsArtistReview: true, geminiUsed: true };
  }

  try {
    const fromFlyer = await extractTicketmakerArtistsFromFlyerWithGemini({
      title,
      flyerImage: flyerBuffer,
    });
    if (fromFlyer.length > 0) {
      return { artists: fromFlyer, needsArtistReview: false, geminiUsed: true };
    }
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    logTicketmakerIngestError({
      stage: 'map',
      errorCode: 'gemini_artists_vision_failed',
      externalId: input.externalId,
      sourceUrl: input.sourceUrl,
      message,
    });
  }

  return { artists: [], needsArtistReview: true, geminiUsed: true };
}