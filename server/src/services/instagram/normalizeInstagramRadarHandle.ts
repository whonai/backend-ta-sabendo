const INSTAGRAM_HANDLE_RE = /^[a-z0-9](?:[a-z0-9._]{0,28}[a-z0-9])?$/;

export type NormalizeInstagramRadarHandleResult =
  | { ok: true; handle: string }
  | { ok: false; code: 'empty' | 'invalid'; message: string };

function handleFromInstagramHostPath(pathname: string): string | null {
  const segments = pathname
    .split('/')
    .map((s) => s.trim())
    .filter(Boolean);
  if (segments.length === 0) return null;
  const first = segments[0]!.toLowerCase();
  if (['p', 'reel', 'reels', 'stories', 'explore', 'accounts'].includes(first)) {
    return null;
  }
  return first.replace(/^@+/, '');
}

/** `@perfil`, `perfil` ou URL instagram.com/perfil → handle minúsculo sem @. */
export function normalizeInstagramRadarHandle(raw: string): NormalizeInstagramRadarHandleResult {
  let text = raw.trim();
  if (!text) {
    return { ok: false, code: 'empty', message: 'Informe o @ do Instagram.' };
  }

  if (/^https?:\/\//i.test(text) || text.includes('instagram.com')) {
    const withProto = /^https?:\/\//i.test(text) ? text : `https://${text}`;
    try {
      const url = new URL(withProto);
      const host = url.hostname.replace(/^www\./i, '').toLowerCase();
      if (host !== 'instagram.com') {
        return {
          ok: false,
          code: 'invalid',
          message: 'Use um link instagram.com/@perfil ou só o nome do perfil.',
        };
      }
      const fromPath = handleFromInstagramHostPath(url.pathname);
      if (!fromPath) {
        return {
          ok: false,
          code: 'invalid',
          message: 'Esse link não é de um perfil (use instagram.com/nome_do_perfil).',
        };
      }
      text = fromPath;
    } catch {
      return { ok: false, code: 'invalid', message: 'URL do Instagram inválida.' };
    }
  } else {
    text = text.replace(/^@+/, '').split(/[?#]/)[0]!.trim().toLowerCase();
  }

  text = text.toLowerCase();
  if (!INSTAGRAM_HANDLE_RE.test(text)) {
    return {
      ok: false,
      code: 'invalid',
      message:
        'Nome de usuário inválido (use letras, números, ponto e underscore; até 30 caracteres).',
    };
  }

  return { ok: true, handle: text };
}

export function parseInstagramTestHandlesEnv(raw: string | undefined): string[] {
  if (!raw?.trim()) return [];
  return raw
    .split(/[,;\s]+/)
    .map((part) => normalizeInstagramRadarHandle(part.trim()))
    .filter((r): r is { ok: true; handle: string } => r.ok)
    .map((r) => r.handle);
}