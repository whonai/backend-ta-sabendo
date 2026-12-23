/** Env truthy: `1` ou `true` (case-insensitive). */
export function collectIgnoreCacheFromEnv(
  env: NodeJS.ProcessEnv,
  keys: readonly string[]
): boolean {
  for (const key of keys) {
    const raw = env[key]?.trim().toLowerCase();
    if (raw === '1' || raw === 'true') return true;
  }
  return false;
}