const ENV_MAX_RPM = 'SYMPLA_MAX_REQUESTS_PER_MINUTE';
export const SYMPLA_DEFAULT_MAX_REQUESTS_PER_MINUTE = 4;

export function resolveSymplaMaxRequestsPerMinute(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env[ENV_MAX_RPM]?.trim();
  if (raw) {
    const n = Number.parseInt(raw, 10);
    if (Number.isFinite(n) && n >= 1 && n <= 60) return n;
  }
  return SYMPLA_DEFAULT_MAX_REQUESTS_PER_MINUTE;
}