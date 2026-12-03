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
  if (summary.pendingEventsCreated === 0) {
    return {
      success: true,
      code: 'collection_no_events',
      message:
        'Coleta concluída, mas nenhum evento novo foi gerado (sem story novo, sem texto de evento ou confiança baixa).',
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