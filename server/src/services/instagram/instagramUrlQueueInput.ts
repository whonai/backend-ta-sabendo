/** Entrada admin/cron: URLs separadas por linha ou vírgula (dedupe por string exata). */
export function splitInstagramUrlQueueInput(input: string): string[] {
  const seen = new Set<string>();
  const lines: string[] = [];
  const chunks = input.split(/[\r\n,]+/);
  for (const chunk of chunks) {
    const trimmed = chunk.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    lines.push(trimmed);
  }
  return lines;
}

export function parseInstagramRadarOverrideUrlsEnv(raw: string | undefined): string[] {
  if (!raw?.trim()) return [];
  return splitInstagramUrlQueueInput(raw);
}