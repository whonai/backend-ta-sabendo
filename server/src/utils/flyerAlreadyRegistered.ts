/** Código HTTP 409 quando o conteúdo do flyer já está publicado (ou fora da fila pending). */
export const DUPLICATE_EVENT_PUBLISH_CODE = 'duplicate_event_publish';

export const FLYER_PUBLISH_BATCH_MAX = 80;

export function flyerAlreadyRegisteredStatusHint(existingStatus: string): string {
  if (existingStatus === 'published') return 'já publicado no mapa';
  if (existingStatus === 'pending_location') return 'aguardando localização';
  if (existingStatus) return `status “${existingStatus}”`;
  return 'já na base';
}

export function flyerAlreadyRegisteredMessage(
  existingStatus: string,
  existingEventId: string
): string {
  const statusHint = flyerAlreadyRegisteredStatusHint(existingStatus);
  return `Mesmo conteúdo já cadastrado (${statusHint}). Revise na fila de curadoria — id ${existingEventId}.`;
}

export class FlyerAlreadyRegisteredError extends Error {
  readonly code = DUPLICATE_EVENT_PUBLISH_CODE;
  readonly existingEventId: string;
  readonly existingStatus: string;

  constructor(existingStatus: string, existingEventId: string) {
    super(flyerAlreadyRegisteredMessage(existingStatus, existingEventId));
    this.name = 'FlyerAlreadyRegisteredError';
    this.existingEventId = existingEventId;
    this.existingStatus = existingStatus;
  }
}

export type FlyerRegistrationPreview = {
  index: number;
  alreadyRegistered: boolean;
  inReviewQueue: boolean;
  existingEventId?: string;
  existingStatus?: string;
  message?: string;
};

/** Pending segue editável (atualiza o card). Publicado e demais status travam novo cadastro. */
export function previewFromExistingFlyer(
  index: number,
  match: { existingEventId: string; existingStatus: string } | null
): FlyerRegistrationPreview {
  if (!match) {
    return { index, alreadyRegistered: false, inReviewQueue: false };
  }
  if (match.existingStatus === 'pending') {
    return {
      index,
      alreadyRegistered: false,
      inReviewQueue: true,
      existingEventId: match.existingEventId,
      existingStatus: match.existingStatus,
    };
  }
  return {
    index,
    alreadyRegistered: true,
    inReviewQueue: false,
    existingEventId: match.existingEventId,
    existingStatus: match.existingStatus,
    message: flyerAlreadyRegisteredMessage(match.existingStatus, match.existingEventId),
  };
}

export type FlyerBatchItemOutcome = 'saved' | 'already_registered' | 'failed';

export type FlyerBatchItemResult = {
  index: number;
  outcome: FlyerBatchItemOutcome;
  existingEventId?: string;
  existingStatus?: string;
  message?: string;
  reusedPendingDuplicate?: boolean;
};

export function summarizeFlyerBatchResults(results: FlyerBatchItemResult[]): {
  saved: number;
  alreadyRegistered: number;
  failed: number;
} {
  let saved = 0;
  let alreadyRegistered = 0;
  let failed = 0;
  for (const result of results) {
    if (result.outcome === 'saved') saved += 1;
    else if (result.outcome === 'already_registered') alreadyRegistered += 1;
    else failed += 1;
  }
  return { saved, alreadyRegistered, failed };
}
