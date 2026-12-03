import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';

export type InstagramAuthMode = 'sessionid' | 'session_file' | 'password' | 'missing';

export type InstagramRuntimeStatus = {
  adapter: string;
  auth: InstagramAuthMode;
  pythonExecutable: string;
  pythonUsesVenv: boolean;
  instagrapiInstalled: boolean | null;
  readyForCollect: boolean;
  blockers: string[];
};

let instagrapiInstalledCache: boolean | null = null;
let instagrapiCheckPromise: Promise<boolean> | null = null;

function resolvePythonExecutable(): string {
  const venvPython = path.join(process.cwd(), 'python', '.venv', 'bin', 'python3');
  if (fs.existsSync(venvPython)) return venvPython;
  const fromDist = path.join(__dirname, '..', '..', 'python', '.venv', 'bin', 'python3');
  if (fs.existsSync(fromDist)) return fromDist;
  return 'python3';
}

export function getInstagramAuthMode(): InstagramAuthMode {
  if (process.env.INSTAGRAM_SESSIONID?.trim()) return 'sessionid';
  const sessionPath = process.env.INSTAGRAM_SESSION_PATH?.trim();
  if (sessionPath && fs.existsSync(sessionPath)) return 'session_file';
  if (process.env.INSTAGRAM_USERNAME?.trim() && process.env.INSTAGRAM_PASSWORD?.trim()) {
    return 'password';
  }
  return 'missing';
}

function buildBlockers(auth: InstagramAuthMode, pythonUsesVenv: boolean, instagrapi: boolean | null): string[] {
  const adapter = (process.env.INSTAGRAM_ADAPTER || 'instagrapi').trim().toLowerCase();
  const blockers: string[] = [];
  if (adapter === 'mock') {
    blockers.push('INSTAGRAM_ADAPTER=mock — coleta real desligada');
  }
  if (auth === 'missing') {
    blockers.push(
      'Credenciais IG ausentes: defina INSTAGRAM_SESSIONID (Render Environment ou server/.env local)'
    );
  }
  if (!pythonUsesVenv) {
    blockers.push(
      'Python venv ausente: cd server && python3 -m venv python/.venv && python/.venv/bin/pip install -r python/requirements.txt'
    );
  }
  if (instagrapi === false) {
    blockers.push('instagrapi não instalado no Python do servidor');
  }
  return blockers;
}

export function getInstagramRuntimeStatus(): InstagramRuntimeStatus {
  const adapter = (process.env.INSTAGRAM_ADAPTER || 'instagrapi').trim().toLowerCase();
  const auth = getInstagramAuthMode();
  const pythonExecutable = resolvePythonExecutable();
  const pythonUsesVenv = pythonExecutable.includes(`${path.sep}.venv${path.sep}`);
  const blockers = buildBlockers(auth, pythonUsesVenv, instagrapiInstalledCache);
  const readyForCollect =
    adapter !== 'mock' &&
    auth !== 'missing' &&
    pythonUsesVenv &&
    instagrapiInstalledCache === true &&
    blockers.length === 0;

  return {
    adapter,
    auth,
    pythonExecutable,
    pythonUsesVenv,
    instagrapiInstalled: instagrapiInstalledCache,
    readyForCollect,
    blockers,
  };
}

function probeInstagrapi(python: string): Promise<boolean> {
  return new Promise(resolve => {
    const child = spawn(python, ['-c', 'import instagrapi'], {
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    let err = '';
    child.stderr.on('data', (chunk: Buffer) => {
      err += chunk.toString();
    });
    child.on('error', () => resolve(false));
    child.on('close', code => resolve(code === 0));
    setTimeout(() => {
      try {
        child.kill();
      } catch {
        /* ignore */
      }
      resolve(false);
    }, 15_000);
  });
}

export function ensureInstagramRuntimeProbed(): Promise<boolean> {
  if (instagrapiInstalledCache !== null) return Promise.resolve(instagrapiInstalledCache);
  if (!instagrapiCheckPromise) {
    const python = resolvePythonExecutable();
    instagrapiCheckPromise = probeInstagrapi(python).then(ok => {
      instagrapiInstalledCache = ok;
      return ok;
    });
  }
  return instagrapiCheckPromise;
}

/** Chamado no boot do servidor — erro visível antes de qualquer collect-once. */
export async function logInstagramRuntimeStatusAtBoot(): Promise<void> {
  await ensureInstagramRuntimeProbed();
  const s = getInstagramRuntimeStatus();
  if (s.readyForCollect) {
    // eslint-disable-next-line no-console
    console.log(
      `[Instagram] Coleta pronta (adapter=${s.adapter}, auth=${s.auth}, python=venv, instagrapi=ok)`
    );
    return;
  }
  // eslint-disable-next-line no-console
  console.error('[Instagram] ⚠️  Coleta NÃO está pronta — collect-once / discover vão falhar até corrigir:');
  for (const line of s.blockers) {
    // eslint-disable-next-line no-console
    console.error(`[Instagram]   · ${line}`);
  }
}