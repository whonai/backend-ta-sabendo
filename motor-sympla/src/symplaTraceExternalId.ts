/** Rastreio pontual no pipeline (coleta manual). Ex.: `SYMPLA_TRACE_EXTERNAL_IDS=3686980` */
export function resolveSymplaTraceExternalIds(env: NodeJS.ProcessEnv = process.env): Set<string> {
  const raw =
    env.SYMPLA_TRACE_EXTERNAL_IDS?.trim() || env.SYMPPLA_TRACE_EXTERNAL_IDS?.trim() || '';
  if (!raw) return new Set();
  return new Set(
    raw
      .split(/[,;\s]+/)
      .map((part) => part.trim())
      .filter((part) => /^\d+$/.test(part))
  );
}

export function isSymplaTracedExternalId(
  externalId: string | null | undefined,
  traced: Set<string>
): boolean {
  return Boolean(externalId && traced.has(externalId));
}

export function symplaTraceLog(
  traced: Set<string>,
  externalId: string | null | undefined,
  stage: string,
  detail: string
): void {
  if (!isSymplaTracedExternalId(externalId, traced)) return;
  console.log(`[sympla-trace:${externalId}] ${stage} — ${detail}`);
}