export type ApifyRuntimeStatus = {
  tokenConfigured: boolean;
  actorId: string | null;
  readyForCollect: boolean;
  blockers: string[];
};

export function getApifyInstagramActorId(): string | null {
  const raw = String(process.env.APIFY_INSTAGRAM_STORIES_ACTOR_ID || '').trim();
  return raw || null;
}

export function getApifyRuntimeStatus(): ApifyRuntimeStatus {
  const tokenConfigured = Boolean(process.env.APIFY_TOKEN?.trim());
  const actorId = getApifyInstagramActorId();
  const blockers: string[] = [];
  if (!tokenConfigured) {
    blockers.push('APIFY_TOKEN ausente no ambiente do servidor');
  }
  if (!actorId) {
    blockers.push(
      'APIFY_INSTAGRAM_STORIES_ACTOR_ID ausente (ex.: usuario/nome-do-actor do Apify Store)'
    );
  }
  return {
    tokenConfigured,
    actorId,
    readyForCollect: blockers.length === 0,
    blockers,
  };
}

export function assertApifyReadyForCollect(): void {
  const status = getApifyRuntimeStatus();
  if (!status.readyForCollect) {
    throw new Error(`Apify não configurado: ${status.blockers.join(' | ')}`);
  }
}