/** Contratos da camada de coleta — independentes de Instagrapi / OCR concreto. */

export type InstagramProfileInfo = {
  username: string;
  fullName?: string;
  biography?: string;
  profilePicUrl?: string;
  externalUrl?: string;
};

export type InstagramMediaType = 'image' | 'video';

export type InstagramStoryItem = {
  mediaId: string;
  username: string;
  mediaType: InstagramMediaType;
  mediaUrl: string;
  thumbnailUrl?: string;
  timestamp: string;
  permalink?: string;
  /** Legenda do post (Apify); usada como hint na extração de evento. */
  caption?: string;
  /** @ que publicou (fonte); pode ≠ estabelecimento do evento. */
  sourceUsername?: string;
  apifyParentPostId?: string;
};

export type InstagramPostItem = {
  mediaId: string;
  username: string;
  mediaType: InstagramMediaType;
  mediaUrl: string;
  thumbnailUrl?: string;
  caption?: string;
  timestamp: string;
  permalink?: string;
  sourceUsername?: string;
  apifyParentPostId?: string;
};

/** Reel do feed (vídeo) — frame com agenda extraído antes do Gemini. */
export type InstagramReelItem = {
  mediaId: string;
  username: string;
  sourceUsername: string;
  videoUrl: string;
  thumbnailUrl?: string;
  caption?: string;
  timestamp: string;
  permalink?: string;
};

export type InstagramSearchUserItem = {
  username: string;
  fullName?: string;
  profilePicUrl?: string;
};

export interface InstagramAdapter {
  getProfile(username: string): Promise<InstagramProfileInfo>;
  getStories(username: string, limit?: number): Promise<InstagramStoryItem[]>;
  getPosts(username: string, limit?: number): Promise<InstagramPostItem[]>;
  searchUsers(query: string, limit?: number): Promise<InstagramSearchUserItem[]>;
}

export type StoryProcessingStatus =
  | 'NEW'
  | 'PROCESSING'
  | 'PROCESSED'
  | 'IGNORED'
  | 'ERROR';

export type PipelineErrorStage =
  | 'COLLECTION_ERROR'
  | 'OCR_ERROR'
  | 'EVENT_EXTRACTION_ERROR';

export type ExtractedEventDraft = {
  title: string | null;
  description: string | null;
  date: string | null;
  startTime: string | null;
  endTime: string | null;
  price: number | null;
  venue: string | null;
  /** Logradouro quando o flyer ou a legenda trazem endereço e o local cadastrado não tem. */
  address?: string | null;
  artist: string | null;
  /** Nomes extraídos do OCR (show, com, listas). */
  artists?: string[];
  category: string | null;
  source: 'instagram';
  sourceUrl: string | null;
  establishmentId: string;
  citySlug?: string;
};

export type EventExtractionResult =
  | {
      isEvent: true;
      confidence: number;
      event: ExtractedEventDraft;
      incompleteFields?: string[];
    }
  | {
      isEvent: false;
      confidence: number;
      reason?: string;
    };

export type OcrResult = {
  text: string;
  confidence?: number;
  engine?: string;
};

export interface OcrService {
  extractTextFromImage(
    imagePath: string,
    options?: { captionHint?: string }
  ): Promise<OcrResult>;
  /** Carrossel Apify: várias fotos do mesmo post em 1 requisição Gemini (ponto2). */
  extractTextFromImages?(
    imagePaths: string[],
    options?: { captionHint?: string; multiImageKind?: 'carousel' | 'reel' }
  ): Promise<OcrResult>;
}
