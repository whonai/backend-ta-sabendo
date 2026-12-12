import { parseInstagramTestHandlesEnv } from './normalizeInstagramRadarHandle';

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

/** Cron/workflow com INSTAGRAM_RADAR_OVERRIDE_URLS: só URLs; sem perfis nem fila. */
export type InstagramRadarCronCollectMode = 'full' | 'override_urls_only';

export type InstagramRadarCronCollectEnv = {
  INSTAGRAM_RADAR_OVERRIDE_URLS?: string;
};

export function resolveInstagramRadarCronCollectMode(
  env: InstagramRadarCronCollectEnv
): InstagramRadarCronCollectMode {
  return parseInstagramRadarOverrideUrlsEnv(env.INSTAGRAM_RADAR_OVERRIDE_URLS).length > 0
    ? 'override_urls_only'
    : 'full';
}

export function isInstagramRadarCronOverrideUrlsMode(env: InstagramRadarCronCollectEnv): boolean {
  return resolveInstagramRadarCronCollectMode(env) === 'override_urls_only';
}

export type InstagramRadarProfileCollectGate = {
  skipProfiles: boolean;
  envHandles: string[];
  fromEnvOverride: boolean;
};

/** Decide se a cron varre perfis ou só URLs explícitas (ignora test_handles no modo URLs). */
export function resolveInstagramRadarProfileCollectGate(
  env: InstagramRadarCronCollectEnv & { INSTAGRAM_TEST_HANDLES?: string }
): InstagramRadarProfileCollectGate {
  if (isInstagramRadarCronOverrideUrlsMode(env)) {
    return { skipProfiles: true, envHandles: [], fromEnvOverride: false };
  }
  const envHandles = parseInstagramTestHandlesEnv(env.INSTAGRAM_TEST_HANDLES);
  if (envHandles.length > 0) {
    return { skipProfiles: false, envHandles, fromEnvOverride: true };
  }
  return { skipProfiles: false, envHandles: [], fromEnvOverride: false };
}