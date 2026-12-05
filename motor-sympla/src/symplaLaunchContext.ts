import type { LaunchOptions } from 'playwright';

/** Playwright nativo + fingerprint do Crawlee (GitHub Actions: headless + Chromium do Playwright). */
export function buildSymplaLaunchOptions(env: NodeJS.ProcessEnv = process.env): LaunchOptions {
  const ci = env.CI === 'true' || env.CI === '1';
  const onLinuxCi =
    ci || env.SYMPPLA_FORCE_CHROMIUM === '1' || process.platform === 'linux';

  const headlessEnv = env.SYMPPLA_HEADLESS?.trim().toLowerCase();
  let headless = false;
  if (headlessEnv === 'true' || headlessEnv === '1') headless = true;
  else if (headlessEnv === 'false' || headlessEnv === '0') headless = false;
  else if (ci || onLinuxCi) headless = true;

  const options: LaunchOptions = { headless };

  if (!onLinuxCi && (process.platform === 'darwin' || process.platform === 'win32')) {
    options.channel = 'chrome';
  }

  return options;
}