export type StoryProcessOutcome =
  | { status: 'pending_created'; eventId: string }
  | { status: 'not_event' }
  | { status: 'low_confidence' }
  | { status: 'duplicate_skipped'; existingEventId: string }
  | { status: 'no_media' }
  | { status: 'error'; message: string };

export type CollectionCycleSummary = {
  /** Preenchido quando a coleta foi limitada a um @ via `collect-once?username=` */
  targetUsername?: string;
  profilesActive: number;
  profilesChecked: number;
  profilesFailed: number;
  storiesFromApi: number;
  storiesNew: number;
  storiesProcessed: number;
  pendingEventsCreated: number;
  storiesIgnoredNotEvent: number;
  storiesIgnoredLowConfidence: number;
  storiesSkippedDuplicate: number;
  storyProcessingErrors: number;
  /** Último erro ao buscar stories (ex.: sessão IG inválida). */
  lastProfileError?: string;
};

export function emptyCollectionSummary(): CollectionCycleSummary {
  return {
    profilesActive: 0,
    profilesChecked: 0,
    profilesFailed: 0,
    storiesFromApi: 0,
    storiesNew: 0,
    storiesProcessed: 0,
    pendingEventsCreated: 0,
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