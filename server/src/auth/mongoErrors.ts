/** Erro E11000 do MongoDB (índice unique violado). */
export function isMongoDuplicateKeyError(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) return false;
  const code = (err as { code?: unknown }).code;
  return code === 11000 || code === '11000';
}