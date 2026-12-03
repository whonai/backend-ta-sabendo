export function isNewlyPublished(previousStatus: string | undefined, nextStatus: string | undefined): boolean {
  const next = (nextStatus || '').trim();
  const prev = (previousStatus || '').trim();
  return next === 'published' && prev !== 'published';
}