import type { CollectionCycleSummary } from './collectionCycleTypes';
import {
  isInstagramReelUrl,
  parseInstagramPostUrl,
  type ParsedInstagramPostUrl,
} from './parseInstagramPostUrl';

export type InstagramRadarUrlResultStatus =
  | 'pending'
  | 'published'
  | 'rejected'
  | 'discarded'
  | 'duplicate'
  | 'already_known'
  | 'no_media'
  | 'error';

export function validateInstagramRadarMediaUrl(raw: string):
  | { ok: true; parsed: ParsedInstagramPostUrl; mediaKind: 'reel' | 'post' }
  | { ok: false; message: string; code: string } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, message: 'Cole a URL do post, reel ou carrossel do Instagram.', code: 'url_required' };
  }
  const parsed = parseInstagramPostUrl(trimmed);
  if (!parsed) {
    return {
      ok: false,
      message:
        'URL inválida. Use um link de post (/p/…), reel (/reel/…) ou carrossel do instagram.com.',
      code: 'invalid_instagram_url',
    };
  }
  const mediaKind = isInstagramReelUrl(trimmed) ? 'reel' : 'post';
  return { ok: true, parsed, mediaKind };
}

export function resolveInstagramRadarUrlCollectPresentation(
  summary: CollectionCycleSummary,
  mediaKind: 'reel' | 'post'
): {
  success: boolean;
  code: string;
  message: string;
  resultStatus: InstagramRadarUrlResultStatus;
  discardReason?: string;
} {
  if (summary.createdPendingEventIds.length > 0) {
    const n = summary.createdPendingEventIds.length;
    return {
      success: true,
      code: 'radar_url_pending_created',
      message: `${n} evento(s) extraído(s) — em revisão (pending).`,
      resultStatus: 'pending',
    };
  }

  if (summary.storiesSkippedDuplicate > 0) {
    return {
      success: true,
      code: 'radar_url_duplicate',
      message: 'Evento já existia no banco (duplicata).',
      resultStatus: 'duplicate',
      discardReason: 'Provável duplicata de evento já cadastrado.',
    };
  }

  const alreadyKnown =
    (summary.reelsGemini?.reelsSkippedAlreadyKnown ?? 0) +
    (summary.apifyGemini?.postsSkippedAlreadyKnown ?? 0);
  if (alreadyKnown > 0 && summary.storiesProcessed === 0) {
    return {
      success: true,
      code: 'radar_url_already_known',
      message: 'Mídia já processada — sem nova extração.',
      resultStatus: 'already_known',
      discardReason: 'Este post/reel já foi coletado e não precisa reprocessar.',
    };
  }

  if (summary.storiesIgnoredLowConfidence > 0) {
    return {
      success: true,
      code: 'radar_url_low_confidence',
      message: 'Conteúdo descartado — confiança baixa na extração.',
      resultStatus: 'discarded',
      discardReason: 'Confiança abaixo do mínimo para criar evento.',
    };
  }

  if (summary.storiesIgnoredNotEvent > 0) {
    return {
      success: true,
      code: 'radar_url_not_event',
      message: 'Conteúdo descartado — não parece ser evento/agenda.',
      resultStatus: 'discarded',
      discardReason: 'Gemini não identificou evento na mídia.',
    };
  }

  if (summary.storyProcessingErrors > 0) {
    return {
      success: false,
      code: 'radar_url_processing_error',
      message: summary.lastProfileError
        ? `Falha ao processar: ${summary.lastProfileError}`
        : 'Falha ao processar mídia (OCR/Gemini ou download).',
      resultStatus: 'error',
      discardReason: summary.lastProfileError,
    };
  }

  if (
    summary.storiesFromApi > 0 &&
    summary.storiesNew === 0 &&
    summary.storiesProcessed === 0 &&
    alreadyKnown === 0
  ) {
    return {
      success: true,
      code: 'radar_url_stories_stuck',
      message:
        `${summary.storiesFromApi} slide(s) mapeados do Apify, mas nenhum entrou na fila Gemini — verifique processingStatus em instagram_stories (ex.: NEW sem OCR).`,
      resultStatus: 'discarded',
      discardReason:
        'Slides já cadastrados sem política de reprocessamento ou mediaId colidindo entre slides do carrossel.',
    };
  }

  if (summary.storiesFromApi === 0) {
    return {
      success: false,
      code: 'radar_url_no_media',
      message: 'Apify não retornou mídia para esta URL.',
      resultStatus: 'no_media',
      discardReason: 'Post/reel inacessível, removido ou URL incorreta.',
    };
  }

  if (mediaKind === 'reel' && (summary.reelsGemini?.reelsSkippedNoVideo ?? 0) > 0) {
    return {
      success: false,
      code: 'radar_url_no_video',
      message: 'Reel sem vídeo utilizável.',
      resultStatus: 'no_media',
      discardReason: 'Não foi possível obter vídeo do reel.',
    };
  }

  return {
    success: true,
    code: 'radar_url_no_event',
    message: 'Coleta concluída — nenhum evento novo para revisão.',
    resultStatus: 'discarded',
    discardReason: 'Nenhum evento pendente foi criado nesta execução.',
  };
}