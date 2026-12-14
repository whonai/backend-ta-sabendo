export type StoryProcessOutcome =
  | { status: 'pending_created'; eventId: string; eventIds?: string[] }
  | { status: 'not_event' }
  | { status: 'low_confidence' }
  | { status: 'duplicate_skipped'; existingEventId: string }
  | { status: 'no_media' }
  | { status: 'error'; message: string };

/** Resumo específico da coleta Apify + Gemini (posts com @ = fonte). */
export type ApifyGeminiReelsCollectMeta = {
  sourceUsername: string;
  reelsFromApi: number;
  reelsFrameExtracted: number;
  /** Total de imagens enviadas ao Gemini (vários quadros por reel). */
  reelsOcrImageCount: number;
  /** Já no banco, sem evento — rodou frame + Gemini de novo. */
  reelsReprocessed: number;
  reelsSkippedAlreadyKnown: number;
  /** Duplicata no mesmo lote Apify (shortcode/permalink). */
  reelsSkippedDedupeInBatch: number;
  /** Já visto na mesma rodada Radar (ex. reel antes de posts). */
  reelsSkippedCrossType: number;
  reelsSkippedNoVideo: number;
  reelsFrameExtractionErrors: number;
};

export type ApifyGeminiCollectMeta = {
  sourceUsername: string;
  instagramRole:
    | 'monitored_establishment'
    | 'content_source_only'
    | 'establishment_auto_registered';
  establishmentAutoRegistered: boolean;
  establishmentVenueId?: string;
  establishmentVenueName?: string;
  /** @deprecated Mantido por compat; não incrementa mais (posts sem tag vão ao Gemini). */
  postsSkippedNoPostLocation: number;
  postsResolvedVenueFromTag: number;
  /** Slides sem tag de local, enviados ao Gemini com venue “flyer”. */
  postsProcessedWithoutLocationTag: number;
  postsSkippedDedupeInBatch: number;
  postsSkippedCrossType: number;
  postsSkippedAlreadyKnown: number;
  /** Reprocessou slide PROCESSED sem linkedEventId (destravamento). */
  postsReprocessedStuckProcessed: number;
  /** IDs únicos de venues criados/atualizados a partir da tag no post. */
  venueIdsFromPostTags: string[];
};

export type CollectionCycleSummary = {
  /** Preenchido quando a coleta foi limitada a um @ via `collect-once?username=` */
  targetUsername?: string;
  /** Preenchido em coleta Apify+Gemini com @ explícito. */
  apifyGemini?: ApifyGeminiCollectMeta;
  /** Preenchido na coleta dedicada de reels (endpoint separado). */
  reelsGemini?: ApifyGeminiReelsCollectMeta;
  profilesActive: number;
  profilesChecked: number;
  profilesFailed: number;
  storiesFromApi: number;
  storiesNew: number;
  storiesProcessed: number;
  pendingEventsCreated: number;
  /** IDs de eventos `pending` criados nesta coleta (confirmação no banco). */
  createdPendingEventIds: string[];
  storiesIgnoredNotEvent: number;
  storiesIgnoredLowConfidence: number;
  storiesSkippedDuplicate: number;
  storyProcessingErrors: number;
  /** Último erro ao buscar stories (ex.: sessão IG inválida). */
  lastProfileError?: string;
};

/** Combina resumos de reels + posts na mesma rodada Radar IG. */
function dedupePendingEventIds(ids: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of ids) {
    const id = String(raw ?? '').trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

export function mergeCollectionCycleSummaries(
  left: CollectionCycleSummary,
  right: CollectionCycleSummary
): CollectionCycleSummary {
  const createdPendingEventIds = dedupePendingEventIds([
    ...left.createdPendingEventIds,
    ...right.createdPendingEventIds,
  ]);
  const pendingFromIds = createdPendingEventIds.length;
  const pendingEventsCreated =
    pendingFromIds > 0
      ? pendingFromIds
      : left.pendingEventsCreated + right.pendingEventsCreated;

  return {
    targetUsername: left.targetUsername ?? right.targetUsername,
    apifyGemini: right.apifyGemini ?? left.apifyGemini,
    reelsGemini: right.reelsGemini ?? left.reelsGemini,
    profilesActive: Math.max(left.profilesActive, right.profilesActive),
    profilesChecked: Math.max(left.profilesChecked, right.profilesChecked),
    profilesFailed: (left.profilesFailed ?? 0) + (right.profilesFailed ?? 0),
    storiesFromApi: left.storiesFromApi + right.storiesFromApi,
    storiesNew: left.storiesNew + right.storiesNew,
    storiesProcessed: left.storiesProcessed + right.storiesProcessed,
    pendingEventsCreated,
    createdPendingEventIds,
    storiesIgnoredNotEvent: left.storiesIgnoredNotEvent + right.storiesIgnoredNotEvent,
    storiesIgnoredLowConfidence:
      left.storiesIgnoredLowConfidence + right.storiesIgnoredLowConfidence,
    storiesSkippedDuplicate: left.storiesSkippedDuplicate + right.storiesSkippedDuplicate,
    storyProcessingErrors: left.storyProcessingErrors + right.storyProcessingErrors,
    lastProfileError: right.lastProfileError ?? left.lastProfileError,
  };
}

export function emptyCollectionSummary(): CollectionCycleSummary {
  return {
    profilesActive: 0,
    profilesChecked: 0,
    profilesFailed: 0,
    storiesFromApi: 0,
    storiesNew: 0,
    storiesProcessed: 0,
    pendingEventsCreated: 0,
    createdPendingEventIds: [],
    storiesIgnoredNotEvent: 0,
    storiesIgnoredLowConfidence: 0,
    storiesSkippedDuplicate: 0,
    storyProcessingErrors: 0,
  };
}

export function collectionResponseFromSummary(summary: CollectionCycleSummary): {
  success: boolean;
  code: string;
  message: string;
  summary: CollectionCycleSummary;
} {
  if (summary.profilesActive === 0) {
    if (summary.targetUsername) {
      return {
        success: false,
        code: 'collection_profile_not_found',
        message: `Perfil monitorado não encontrado para @${summary.targetUsername}. Cadastre via POST /api/admin/instagram-profiles.`,
        summary,
      };
    }
    return {
      success: true,
      code: 'collection_no_profiles',
      message: 'Nenhum perfil Instagram ativo para monitorar.',
      summary,
    };
  }
  if (summary.profilesFailed > 0 && summary.profilesChecked === 0 && summary.storiesFromApi === 0) {
    const hint = summary.lastProfileError
      ? ` Detalhe: ${summary.lastProfileError}`
      : ' Verifique INSTAGRAM_SESSIONID (ou user/senha) no servidor e os logs [Instagram] ERRO.';
    return {
      success: false,
      code: 'collection_fetch_failed',
      message: `Não foi possível buscar stories no Instagram (falha na API/sessão — não significa que o perfil não tenha story).${hint}`,
      summary,
    };
  }
  if (summary.pendingEventsCreated === 0) {
    if (summary.storiesFromApi > 0 && summary.storiesNew === 0) {
      return {
        success: true,
        code: 'collection_stories_already_known',
        message: `${summary.storiesFromApi} story(s) no Instagram, mas já estavam no banco — nada novo para OCR. Apague o registro em instagram_stories ou espere story novo.`,
        summary,
      };
    }
    if (summary.storiesProcessed > 0) {
      const bits: string[] = [];
      if (summary.storiesIgnoredNotEvent) {
        bits.push(`${summary.storiesIgnoredNotEvent} não parecem evento (OCR/extrator)`);
      }
      if (summary.storiesIgnoredLowConfidence) {
        bits.push(`${summary.storiesIgnoredLowConfidence} descartados por confiança baixa`);
      }
      if (summary.storiesSkippedDuplicate) {
        bits.push(`${summary.storiesSkippedDuplicate} duplicado(s)`);
      }
      if (summary.storyProcessingErrors) {
        bits.push(`${summary.storyProcessingErrors} erro(s) no pipeline`);
      }
      const detail = bits.length ? bits.join('; ') : 'nenhum passou nos filtros';
      return {
        success: true,
        code: 'collection_stories_filtered',
        message: `${summary.storiesProcessed} story(s) processado(s), 0 evento em revisão: ${detail}.`,
        summary,
      };
    }
    return {
      success: true,
      code: 'collection_no_stories',
      message: 'Coleta OK: nenhum story ativo no Instagram neste momento.',
      summary,
    };
  }
  return {
    success: true,
    code: 'collection_events_created',
    message: `${summary.pendingEventsCreated} evento(s) novo(s) em revisão (pending).`,
    summary,
  };
}

export function emptyApifyGeminiReelsCollectMeta(
  sourceUsername: string
): ApifyGeminiReelsCollectMeta {
  return {
    sourceUsername,
    reelsFromApi: 0,
    reelsFrameExtracted: 0,
    reelsOcrImageCount: 0,
    reelsReprocessed: 0,
    reelsSkippedAlreadyKnown: 0,
    reelsSkippedDedupeInBatch: 0,
    reelsSkippedCrossType: 0,
    reelsSkippedNoVideo: 0,
    reelsFrameExtractionErrors: 0,
  };
}

export function emptyApifyGeminiCollectMeta(sourceUsername: string): ApifyGeminiCollectMeta {
  return {
    sourceUsername,
    instagramRole: 'content_source_only',
    establishmentAutoRegistered: false,
    postsSkippedNoPostLocation: 0,
    postsResolvedVenueFromTag: 0,
    postsProcessedWithoutLocationTag: 0,
    postsSkippedDedupeInBatch: 0,
    postsSkippedCrossType: 0,
    postsSkippedAlreadyKnown: 0,
    postsReprocessedStuckProcessed: 0,
    venueIdsFromPostTags: [],
  };
}

/** Mensagens alinhadas ao modelo @ fonte + local na tag (coleta Apify posts). */
export function apifyGeminiCollectionResponseFromSummary(
  summary: CollectionCycleSummary,
  mediaKind: 'stories' | 'posts'
): ReturnType<typeof collectionResponseFromSummary> {
  const base = collectionResponseFromSummary(summary);
  const meta = summary.apifyGemini;

  if (mediaKind !== 'posts' || !meta) {
    return base;
  }

  const roleLabel =
    meta.instagramRole === 'establishment_auto_registered'
      ? `@${meta.sourceUsername} reconhecido como estabelecimento e cadastrado como monitorado.`
      : meta.instagramRole === 'monitored_establishment'
        ? `@${meta.sourceUsername} já era monitorado.`
        : `@${meta.sourceUsername} fonte de posts — último post enviado ao Gemini (tag opcional).`;

  const venueBits: string[] = [];
  if (meta.postsResolvedVenueFromTag > 0) {
    venueBits.push(
      `${meta.postsResolvedVenueFromTag} slide(s) com local da tag no post`
    );
  }
  if (meta.postsProcessedWithoutLocationTag > 0) {
    venueBits.push(
      `${meta.postsProcessedWithoutLocationTag} slide(s) sem tag → OCR/Gemini no flyer`
    );
  }
  if (meta.venueIdsFromPostTags.length > 0) {
    venueBits.push(`${meta.venueIdsFromPostTags.length} estabelecimento(s) no mapa`);
  }
  if (meta.postsSkippedNoPostLocation > 0) {
    venueBits.push(
      `${meta.postsSkippedNoPostLocation} slide(s) sem tag de local (ignorados)`
    );
  }
  const venueDetail = venueBits.length ? ` ${venueBits.join('; ')}.` : '';

  if (base.code === 'collection_profile_not_found') {
    return {
      success: false,
      code: 'collection_profile_not_found',
      message:
        `Perfil @${meta.sourceUsername} não encontrado para coleta Apify. Verifique o @ e tente de novo.`,
      summary,
    };
  }

  if (base.code === 'collection_fetch_failed') {
    return base;
  }

  if (summary.pendingEventsCreated > 0) {
    return {
      success: true,
      code: 'collection_apify_posts_events_created',
      message: `${roleLabel} ${summary.pendingEventsCreated} evento(s) em revisão (pending).${venueDetail}`,
      summary,
    };
  }

  if (
    meta.postsSkippedNoPostLocation > 0 &&
    meta.postsProcessedWithoutLocationTag === 0 &&
    summary.storiesNew === 0 &&
    summary.storiesFromApi > 0
  ) {
    return {
      success: true,
      code: 'collection_apify_posts_no_location',
      message: `${roleLabel} Apify trouxe ${summary.storiesFromApi} slide(s), mas nenhum foi processado (sem tag e sem venue).${venueDetail}`,
      summary,
    };
  }

  if (base.code === 'collection_stories_filtered' || base.code === 'collection_stories_already_known') {
    return {
      ...base,
      code:
        base.code === 'collection_stories_already_known'
          ? 'collection_apify_posts_already_known'
          : 'collection_apify_posts_filtered',
      message: `${roleLabel} ${base.message}${venueDetail}`,
    };
  }

  if (base.code === 'collection_no_stories') {
    return {
      success: true,
      code: 'collection_apify_posts_empty',
      message: `${roleLabel} Nenhum post/slide retornado pela Apify nesta chamada.`,
      summary,
    };
  }

  if (meta.establishmentAutoRegistered && summary.pendingEventsCreated === 0) {
    return {
      success: true,
      code: 'collection_apify_establishment_registered',
      message: `${roleLabel}${venueDetail} Nenhum evento novo em revisão nesta rodada.`,
      summary,
    };
  }

  return {
    ...base,
    message: `${roleLabel} ${base.message}${venueDetail}`,
  };
}

/** Respostas da coleta Apify + frame + Gemini (reels do feed). */
export function apifyGeminiReelsCollectionResponseFromSummary(
  summary: CollectionCycleSummary
): ReturnType<typeof collectionResponseFromSummary> {
  const meta = summary.reelsGemini;
  const user = summary.targetUsername ?? meta?.sourceUsername ?? '?';
  const roleLabel = `@${user} reels do feed — frame do vídeo → Gemini (programação multi-evento).`;

  const detailBits: string[] = [];
  if (meta) {
    if (meta.reelsFrameExtracted > 0) {
      detailBits.push(`${meta.reelsFrameExtracted} frame(s) de agenda capturado(s)`);
    }
    if (meta.reelsReprocessed > 0) {
      detailBits.push(`${meta.reelsReprocessed} reel(s) reprocessado(s) (sem evento antes)`);
    }
    if (meta.reelsSkippedAlreadyKnown > 0) {
      detailBits.push(`${meta.reelsSkippedAlreadyKnown} reel(s) já com evento — pulados`);
    }
    if (meta.reelsFrameExtractionErrors > 0) {
      detailBits.push(`${meta.reelsFrameExtractionErrors} erro(s) ao extrair frame`);
    }
  }
  const detail = detailBits.length ? ` ${detailBits.join('; ')}.` : '';

  if (summary.lastProfileError && summary.storiesFromApi === 0 && summary.profilesFailed > 0) {
    return {
      success: false,
      code: 'collection_reels_fetch_failed',
      message: `${roleLabel} Apify/ffmpeg falhou: ${summary.lastProfileError}${detail}`,
      summary,
    };
  }

  if (summary.pendingEventsCreated > 0) {
    return {
      success: true,
      code: 'collection_apify_reels_events_created',
      message: `${roleLabel} ${summary.pendingEventsCreated} evento(s) em revisão (pending).${detail}`,
      summary,
    };
  }

  if (meta && meta.reelsFromApi > 0 && summary.storiesNew === 0) {
    return {
      success: true,
      code: 'collection_apify_reels_already_known',
      message: `${roleLabel} ${meta.reelsFromApi} reel(s) na Apify, todos já no banco.${detail}`,
      summary,
    };
  }

  if (summary.storiesProcessed > 0) {
    const notEv = summary.storiesIgnoredNotEvent;
    const reason =
      notEv > 0
        ? ` Gemini leu o vídeo, mas ${notEv} reel(s) não viraram evento (frame sem agenda, OCR vazio ou extrator rejeitou).`
        : '';
    return {
      success: true,
      code: 'collection_apify_reels_filtered',
      message: `${roleLabel} ${summary.storiesProcessed} reel(s) processado(s), 0 evento em revisão.${reason}${detail}`,
      summary,
    };
  }

  if (meta && meta.reelsFromApi === 0) {
    return {
      success: true,
      code: 'collection_apify_reels_empty',
      message: `${roleLabel} Nenhum reel retornado pela Apify nesta chamada.`,
      summary,
    };
  }

  return {
    success: true,
    code: 'collection_apify_reels_ok',
    message: `${roleLabel} Coleta finalizada.${detail}`,
    summary,
  };
}