/** Lê env canônico `SYMPLA_IGNORE_CACHE`; aceita typo legado `SYMPPLA_IGNORE_CACHE`. */
function symplaIgnoreCacheRaw(env: NodeJS.ProcessEnv): string | undefined {
  const primary = env.SYMPLA_IGNORE_CACHE?.trim();
  if (primary) return primary;
  return env.SYMPPLA_IGNORE_CACHE?.trim();
}

/** Quando true, não pula páginas de evento recentes no Mongo (reprocessa artistas e demais campos). */
export function symplaIgnoreCache(env: NodeJS.ProcessEnv = process.env): boolean {
  const raw = symplaIgnoreCacheRaw(env);
  return raw === '1' || raw === 'true';
}