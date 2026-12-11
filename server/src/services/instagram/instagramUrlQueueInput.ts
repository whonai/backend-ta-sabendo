/** Entrada admin: várias URLs separadas por linha (dedupe por linha exata). */
export function splitInstagramUrlQueueInput(input: string): string[] {
  const seen = new Set<string>();
  const lines: string[] = [];
  for (const line of input.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    lines.push(trimmed);
  }
  return lines;
}